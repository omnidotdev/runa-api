/**
 * Project board background upload route.
 *
 * Accepts a single multipart image plus the target `projectId`, authorizes the
 * uploader against the project, enforces per-org storage limits, writes the
 * bytes to object storage under a background key, and returns the storage key
 * (`assetId`), its serve URL, and a blur-up placeholder (`lqip`). The client
 * persists the key and placeholder inside
 * `project.background` via the `updateProject` GraphQL mutation, where the
 * Project authorization plugin gates the write, and rebuilds an optimized serve
 * URL (the serve route resizes/reencodes on the fly).
 *
 * Mirrors projectAvatar.route.ts; backgrounds differ only in their key prefix
 * and the shape of what the client stores (an asset id, not a bare URL).
 */

import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { Elysia, t } from "elysia";

import { isUuid } from "lib/accountExport/accountExportAuth";
import { checkPermission } from "lib/authz";
import { protectRoutes } from "lib/config/env.config";
import { dbPool } from "lib/db/db";
import { projects } from "lib/db/schema";
import { isWithinLimit } from "lib/entitlements";
import {
  FEATURE_KEYS,
  billingBypassOrgIds,
} from "lib/graphql/plugins/authorization/constants";
import { imageRefusal, moderateImage } from "lib/moderation/image";
import { storage } from "lib/providers";
import { makeProjectLqip } from "./lqip";
import {
  MAX_PROJECT_IMAGE_BYTES,
  extensionForMimeType,
  validateUpload,
} from "./mediaConfig";
import { referencedProjectMediaKey } from "./projectMediaKeys";
import {
  deleteStoredObject,
  discardProjectMedia,
  recordProjectMedia,
  totalBytes,
  unsavedProjectMedia,
} from "./projectMediaStore";
import { getOrganizationStorageBytes } from "./storageUsage";
import { proxiedUrl, resolveSubject } from "./util";

/** One year, in seconds, for immutable content-hashed object caching */
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

const projectBackgroundRoutes = new Elysia({ prefix: "/api/projects" }).post(
  "/background",
  async ({ request, body, set }) => {
    const { sub, token } = await resolveSubject(
      request.headers.get("authorization"),
    );

    if (!sub && protectRoutes) {
      set.status = 401;
      return { error: "Unauthorized" };
    }

    const { file, projectId } = body;
    if (!file) {
      set.status = 400;
      return { error: "No file provided" };
    }

    const validation = validateUpload(
      file.type,
      file.size,
      MAX_PROJECT_IMAGE_BYTES,
    );
    if ("error" in validation) {
      set.status = file.size > 0 ? 415 : 400;
      return { error: validation.error };
    }
    // Backgrounds must be images
    if (validation.kind !== "image") {
      set.status = 415;
      return { error: "Background must be an image" };
    }

    if (!isUuid(projectId)) {
      set.status = 404;
      return { error: "Project not found" };
    }

    // Resolve the project's owning org for authorization + scoping
    const [project] = await dbPool
      .select({
        organizationId: projects.organizationId,
        background: projects.background,
      })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      set.status = 404;
      return { error: "Project not found" };
    }

    // Editor permission on the project is required to set its background
    if (sub) {
      const allowed = await checkPermission(
        sub,
        "project",
        projectId,
        "editor",
        token ?? "",
      );
      if (!allowed) {
        set.status = 403;
        return { error: "Forbidden" };
      }
    }

    // Per-file size gate
    const withinFileLimit = await isWithinLimit(
      { organizationId: project.organizationId },
      FEATURE_KEYS.MAX_ATTACHMENT_BYTES,
      file.size,
      billingBypassOrgIds,
    );
    if (!withinFileLimit) {
      set.status = 413;
      return { error: "File exceeds the per-file size limit for this plan" };
    }

    // Earlier background uploads that were never saved onto the project are
    // replaced by this one, so their bytes do not count against it
    const unsaved = await unsavedProjectMedia(
      projectId,
      "background",
      referencedProjectMediaKey(project, "background"),
    );

    // Per-org total storage gate (attachments plus project images)
    const usedBytes = await getOrganizationStorageBytes(project.organizationId);

    const withinStorageLimit = await isWithinLimit(
      { organizationId: project.organizationId },
      FEATURE_KEYS.MAX_STORAGE_BYTES,
      usedBytes - totalBytes(unsaved) + file.size,
      billingBypassOrgIds,
    );
    if (!withinStorageLimit) {
      set.status = 413;
      return { error: "Workspace has reached its storage limit" };
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Screen the background through See Less before storing. A hard "block"
    // verdict rejects the upload; lesser verdicts pass. Fails open
    const refusal = imageRefusal(await moderateImage(buffer, file.type));
    if (refusal) {
      set.status = refusal.status;
      return { code: refusal.code, error: refusal.error };
    }

    const extension = extensionForMimeType(file.type);
    const storageKey = `runa/${project.organizationId}/backgrounds/${randomUUID()}.${extension}`;

    try {
      await storage.upload({
        key: storageKey,
        body: buffer,
        contentType: file.type,
        cacheControl: `public, max-age=${ONE_YEAR_SECONDS}, immutable`,
      });
    } catch (error) {
      console.error("[ProjectBackground] Upload failed:", error);
      set.status = 502;
      return { error: "Failed to store background" };
    }

    // Count the stored bytes toward the workspace storage total. An object
    // that cannot be counted is removed rather than kept uncounted
    try {
      await recordProjectMedia({
        projectId,
        organizationId: project.organizationId,
        slot: "background",
        storageKey,
        fileSize: buffer.byteLength,
      });
    } catch (error) {
      console.error("[ProjectBackground] Storage accounting failed:", error);
      await deleteStoredObject(storageKey);
      set.status = 500;
      return { error: "Failed to store background" };
    }

    // Free the earlier unsaved uploads this one replaces
    await discardProjectMedia(unsaved);

    set.status = 201;
    return {
      assetId: storageKey,
      url: proxiedUrl(storageKey),
      lqip: await makeProjectLqip(buffer),
    };
  },
  {
    body: t.Object({
      file: t.File(),
      projectId: t.String(),
    }),
  },
);

export default projectBackgroundRoutes;
