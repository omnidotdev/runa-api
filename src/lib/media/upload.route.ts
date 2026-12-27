/**
 * Task attachment upload route.
 *
 * Accepts a single multipart file plus the target `taskId` (and optional
 * `postId` when the file was dropped into a comment), authorizes the uploader
 * against the task's project (a member who wrote the task or the comment, or an
 * editor of the project), enforces per-org storage limits, derives image
 * thumbnails/placeholders, writes the bytes to object storage, and persists the
 * `attachment` row. Returns the created record.
 */

import { createHash } from "node:crypto";

import { generateLqip } from "@omnidotdev/providers/media-server";
import { eq } from "drizzle-orm";
import { Elysia, t } from "elysia";
import sharp from "sharp";

import { isUuid } from "lib/accountExport/accountExportAuth";
import { checkPermission } from "lib/authz";
import { protectRoutes } from "lib/config/env.config";
import { dbPool } from "lib/db/db";
import { attachments, posts, projects, tasks, users } from "lib/db/schema";
import { isWithinLimit } from "lib/entitlements";
import { buildResourceEvent } from "lib/events/resourceEvent";
import {
  FEATURE_KEYS,
  billingBypassOrgIds,
} from "lib/graphql/plugins/authorization/constants";
import { imageRefusal, moderateImage } from "lib/moderation/image";
import { events, storage } from "lib/providers";
import { extensionForMimeType, validateUpload } from "./mediaConfig";
import { getOrganizationStorageBytes } from "./storageUsage";
import { proxiedUrl, resolveSubject } from "./util";

import type { AttachmentMetadata } from "lib/db/schema/attachment.table";

/** One year, in seconds, for immutable content-hashed object caching */
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Generated thumbnail width in pixels */
const THUMBNAIL_WIDTH = 480;

const attachmentUploadRoutes = new Elysia({ prefix: "/api/attachments" }).post(
  "/upload",
  async ({ request, body, set }) => {
    const { sub, token } = await resolveSubject(
      request.headers.get("authorization"),
    );

    if (!sub && protectRoutes) {
      set.status = 401;
      return { error: "Unauthorized" };
    }

    const { file, taskId, postId } = body;
    if (!file) {
      set.status = 400;
      return { error: "No file provided" };
    }

    const validation = validateUpload(file.type, file.size);
    if ("error" in validation) {
      set.status = file.size > 0 ? 415 : 400;
      return { error: validation.error };
    }
    const { kind } = validation;

    if (!isUuid(taskId)) {
      set.status = 404;
      return { error: "Task not found" };
    }

    // Resolve the task and its owning org/project for authorization + scoping
    const [task] = await dbPool
      .select({
        projectId: tasks.projectId,
        organizationId: projects.organizationId,
        authorId: tasks.authorId,
      })
      .from(tasks)
      .innerJoin(projects, eq(tasks.projectId, projects.id))
      .where(eq(tasks.id, taskId))
      .limit(1);

    if (!task) {
      set.status = 404;
      return { error: "Task not found" };
    }

    // Member permission on the project is required to attach
    if (sub) {
      const allowed = await checkPermission(
        sub,
        "project",
        task.projectId,
        "member",
        token ?? "",
      );
      if (!allowed) {
        set.status = 403;
        return { error: "Forbidden" };
      }
    }

    // A file dropped into a comment must name a comment on this same task, so
    // an upload never attaches to a comment in another project or workspace
    let commentAuthorId: string | null = null;
    if (postId) {
      if (!isUuid(postId)) {
        set.status = 404;
        return { error: "Comment not found" };
      }

      const [post] = await dbPool
        .select({ taskId: posts.taskId, authorId: posts.authorId })
        .from(posts)
        .where(eq(posts.id, postId))
        .limit(1);
      if (post?.taskId !== taskId) {
        set.status = 404;
        return { error: "Comment not found" };
      }
      commentAuthorId = post.authorId;
    }

    // Resolve the local uploader record (nullable: file survives user deletion)
    // Full row (not just id) so the emitted event can carry the actor's name for
    // the activity feed via `eventMeta`
    const author = sub
      ? await dbPool.query.users.findFirst({
          where: eq(users.identityProviderId, sub),
        })
      : undefined;

    // Attaching edits the task (or the comment it was dropped into): only the
    // task's author, the comment's author, or an editor of the project (a
    // workspace admin or owner), mirroring updateTask and updatePost
    if (sub) {
      const ownsTarget =
        author != null &&
        (task.authorId === author.id || commentAuthorId === author.id);
      const allowed =
        ownsTarget ||
        (await checkPermission(
          sub,
          "project",
          task.projectId,
          "editor",
          token ?? "",
        ));
      if (!allowed) {
        set.status = 403;
        return { error: "Forbidden" };
      }
    }

    // Per-file size gate
    const withinFileLimit = await isWithinLimit(
      { organizationId: task.organizationId },
      FEATURE_KEYS.MAX_ATTACHMENT_BYTES,
      file.size,
      billingBypassOrgIds,
    );
    if (!withinFileLimit) {
      set.status = 413;
      return { error: "File exceeds the per-file size limit for this plan" };
    }

    // Per-org total storage gate
    const usedBytes = await getOrganizationStorageBytes(task.organizationId);

    const withinStorageLimit = await isWithinLimit(
      { organizationId: task.organizationId },
      FEATURE_KEYS.MAX_STORAGE_BYTES,
      usedBytes + file.size,
      billingBypassOrgIds,
    );
    if (!withinStorageLimit) {
      set.status = 413;
      return { error: "Workspace has reached its storage limit" };
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Screen images through See Less before processing or storing. A hard
    // "block" verdict rejects the upload; lesser verdicts pass. Fails open
    if (kind === "image") {
      const refusal = imageRefusal(await moderateImage(buffer, file.type));
      if (refusal) {
        set.status = refusal.status;
        return { code: refusal.code, error: refusal.error };
      }
    }

    const hash = createHash("sha256").update(buffer).digest("hex").slice(0, 12);
    const extension = extensionForMimeType(file.type);
    const storageKey = `runa/${task.organizationId}/${taskId}/${hash}.${extension}`;

    // Derive dimensions, thumbnail, and blur-up placeholder for images
    let width: number | null = null;
    let height: number | null = null;
    const metadata: AttachmentMetadata = {};

    if (kind === "image") {
      try {
        const meta = await sharp(buffer).metadata();
        width = meta.width ?? null;
        height = meta.height ?? null;

        const thumb = await sharp(buffer)
          .resize(THUMBNAIL_WIDTH, null, { withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer({ resolveWithObject: true });
        const thumbKey = `runa/${task.organizationId}/${taskId}/thumb/${hash}.webp`;
        await storage.upload({
          key: thumbKey,
          body: thumb.data,
          contentType: "image/webp",
          cacheControl: `public, max-age=${ONE_YEAR_SECONDS}, immutable`,
        });
        metadata.thumbnailUrl = proxiedUrl(thumbKey);
        metadata.thumbnailWidth = thumb.info.width;
        metadata.thumbnailHeight = thumb.info.height;
      } catch (error) {
        // Non-fatal: store the original without a thumbnail
        console.warn("[Attachments] Image processing failed:", error);
      }

      // Best-effort and independent of the thumbnail, so a failed thumbnail
      // still keeps its placeholder
      const lqip = await generateLqip(buffer);
      if (lqip) metadata.lqip = lqip;
    }

    try {
      await storage.upload({
        key: storageKey,
        body: buffer,
        contentType: file.type,
        cacheControl: `public, max-age=${ONE_YEAR_SECONDS}, immutable`,
      });
    } catch (error) {
      console.error("[Attachments] Upload failed:", error);
      set.status = 502;
      return { error: "Failed to store attachment" };
    }

    const [record] = await dbPool
      .insert(attachments)
      .values({
        taskId,
        postId: postId ?? null,
        authorId: author?.id ?? null,
        organizationId: task.organizationId,
        filename: file.name,
        mimeType: file.type,
        fileSize: file.size,
        kind,
        storageKey,
        url: proxiedUrl(storageKey),
        width,
        height,
        metadata,
      })
      .returning();

    // Task-scoped so it lands in the task's activity feed ("added <file>"). Skip
    // comment-inline drops (postId set): those are covered by the comment event,
    // so surfacing them again would double up the timeline.
    if (postId == null) {
      void events
        .emit(
          buildResourceEvent(
            {
              entity: "attachment",
              action: "created",
              nameColumn: "filename",
              orgVia: "direct",
            },
            taskId,
            record,
            author ?? null,
            [{ field: "attachments", label: `added ${record.filename}` }],
          ),
        )
        .catch((error: unknown) => {
          console.warn("[Attachments] Event emit failed:", error);
        });
    }

    set.status = 201;
    return record;
  },
  {
    body: t.Object({
      file: t.File(),
      taskId: t.String(),
      postId: t.Optional(t.String()),
    }),
  },
);

export default attachmentUploadRoutes;
