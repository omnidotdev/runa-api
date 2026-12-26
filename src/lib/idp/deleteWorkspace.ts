/**
 * Deletion of a workspace whose identity-provider organization is gone.
 *
 * `organization.deleted` is final: the identity provider sends it only after
 * its own restore window has passed, so nothing here is kept for a grace
 * period. Everything Runa holds for the workspace is removed: its rows in the
 * database, its objects in storage, its search documents, and its project
 * tuples in the authorization store. Every step is idempotent, so a redelivery
 * (or a retry after a step failed) finishes the job and deletes nothing twice
 */

import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { eq, inArray, sql } from "drizzle-orm";

import {
  deleteTuples,
  enqueueWardenSync,
  isTransactionalSyncMode,
} from "lib/authz";
import { S3_BUCKET } from "lib/config/env.config";
import {
  apiToken,
  attachments,
  calendarFeedToken,
  labels,
  productProjectGrant,
  projectColumns,
  projectLabels,
  projectMedia,
  projects,
  settings,
  webhookDelivery,
  webhookEndpoint,
} from "lib/db/schema";
import { s3 } from "lib/media/s3Client";
import { runaIndexes, search } from "lib/search/client";

import type { S3Client } from "@aws-sdk/client-s3";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "lib/db/schema";

type Database = NodePgDatabase<typeof schema>;

/** Rows removed per table, keyed by table name */
type WorkspaceRowsDeleted = Record<string, number>;

/** What a workspace deletion removed */
export interface WorkspaceDeletion {
  /** Ids of the projects that were deleted (their tuples are removed too) */
  projectIds: string[];
  /** Rows removed per root table; cascades remove the rows under them */
  rows: WorkspaceRowsDeleted;
}

/** Postgres error codes worth retrying the whole transaction for */
const RETRYABLE_CODES = new Set([
  // deadlock_detected
  "40P01",
  // serialization_failure
  "40001",
]);

const MAX_ATTEMPTS = 3;

/**
 * Delete every row Runa keeps for a workspace, in one transaction.
 *
 * Runa's tables carry no foreign key to the organization (it lives in the
 * identity provider), so each table keyed by `organization_id` is deleted
 * directly and cascading foreign keys remove what hangs off it: a project
 * takes its columns, tasks, comments, reactions, assignees, attachments,
 * labels, links, media, preferences and feed tokens with it.
 *
 * Locks are taken in one fixed order (the settings row first, as the
 * workspace's mutex, then the tables in the order listed below), so two
 * deliveries of the same event serialize instead of deadlocking. A deadlock
 * with an unrelated writer (an account deletion cascading through the same
 * tasks) is retried.
 *
 * `row_security` is switched off for the transaction. Runa does not enable
 * row-level security today; if a table ever gains it, Postgres then refuses
 * the statement instead of silently filtering it to zero rows, which would
 * read as a successful deletion while deleting nothing
 * @param db - Database to delete from
 * @param organizationId - Identity provider organization id
 */
export const deleteWorkspaceRows = async (
  db: Database,
  organizationId: string,
): Promise<WorkspaceDeletion> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`set local row_security = off`);

        await tx
          .select({ id: settings.id })
          .from(settings)
          .where(eq(settings.organizationId, organizationId))
          .for("update");

        const rows: WorkspaceRowsDeleted = {};

        const endpoints = tx
          .select({ id: webhookEndpoint.id })
          .from(webhookEndpoint)
          .where(eq(webhookEndpoint.organizationId, organizationId));

        rows.webhook_delivery = (
          await tx
            .delete(webhookDelivery)
            .where(inArray(webhookDelivery.endpointId, endpoints))
            .returning({ id: webhookDelivery.id })
        ).length;

        rows.webhook_endpoint = (
          await tx
            .delete(webhookEndpoint)
            .where(eq(webhookEndpoint.organizationId, organizationId))
            .returning({ id: webhookEndpoint.id })
        ).length;

        rows.product_project_grant = (
          await tx
            .delete(productProjectGrant)
            .where(eq(productProjectGrant.organizationId, organizationId))
            .returning({ id: productProjectGrant.id })
        ).length;

        rows.calendar_feed_token = (
          await tx
            .delete(calendarFeedToken)
            .where(eq(calendarFeedToken.organizationId, organizationId))
            .returning({ id: calendarFeedToken.id })
        ).length;

        const deletedProjects = await tx
          .delete(projects)
          .where(eq(projects.organizationId, organizationId))
          .returning({ id: projects.id });
        rows.project = deletedProjects.length;

        // The cascade from projects already removes these; anything left was
        // keyed to the workspace without a surviving parent
        rows.attachment = (
          await tx
            .delete(attachments)
            .where(eq(attachments.organizationId, organizationId))
            .returning({ id: attachments.id })
        ).length;

        rows.project_media = (
          await tx
            .delete(projectMedia)
            .where(eq(projectMedia.organizationId, organizationId))
            .returning({ id: projectMedia.id })
        ).length;

        rows.label = (
          await tx
            .delete(labels)
            .where(eq(labels.organizationId, organizationId))
            .returning({ id: labels.id })
        ).length;

        rows.project_label = (
          await tx
            .delete(projectLabels)
            .where(eq(projectLabels.organizationId, organizationId))
            .returning({ id: projectLabels.id })
        ).length;

        rows.project_column = (
          await tx
            .delete(projectColumns)
            .where(eq(projectColumns.organizationId, organizationId))
            .returning({ id: projectColumns.id })
        ).length;

        rows.api_token = (
          await tx
            .delete(apiToken)
            .where(eq(apiToken.organizationId, organizationId))
            .returning({ id: apiToken.id })
        ).length;

        rows.settings = (
          await tx
            .delete(settings)
            .where(eq(settings.organizationId, organizationId))
            .returning({ id: settings.id })
        ).length;

        return {
          projectIds: deletedProjects.map((project) => project.id),
          rows,
        };
      });
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS || !RETRYABLE_CODES.has(postgresCode(err)))
        throw err;
    }
  }
};

/** The SQLSTATE of a Postgres error, also when a driver wraps it as the cause */
const postgresCode = (err: unknown): string => {
  const own = (err as { code?: unknown } | null)?.code;
  if (typeof own === "string") return own;

  const cause = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof cause === "string" ? cause : "";
};

/** Pages of up to 1000 keys listed per delivery before handing over to a retry */
const MAX_LIST_PAGES = 100;

/**
 * Delete every stored object of a workspace: attachments, their thumbnails,
 * and project avatars and backgrounds, all of which live under
 * `runa/<organizationId>/`. Throws when an object could not be deleted or more
 * remain than one pass covers, so the delivery fails and is retried; objects
 * already gone are not an error
 * @param organizationId - Identity provider organization id (validated by the caller)
 * @param client - S3 client, or null when object storage is not configured
 * @param bucket - Bucket the objects live in
 * @returns Number of objects deleted
 */
export const deleteWorkspaceObjects = async (
  organizationId: string,
  client: Pick<S3Client, "send"> | null = s3,
  bucket: string | undefined = S3_BUCKET,
): Promise<number> => {
  // Without storage nothing was ever persisted
  if (!client || !bucket) return 0;

  if (!organizationId) throw new Error("organization id required");

  const prefix = `runa/${organizationId}/`;
  let deleted = 0;

  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    // Always list from the start: deleted keys drop out of the listing
    const listed = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        MaxKeys: 1000,
      }),
    );

    const keys = (listed.Contents ?? [])
      .map((object) => object.Key)
      .filter((key): key is string => !!key && key.startsWith(prefix));

    if (!keys.length) return deleted;

    const result = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );

    if (result.Errors?.length) {
      throw new Error("workspace objects not deleted", {
        cause: { code: result.Errors[0]?.Code },
      });
    }

    deleted += keys.length;

    if (!listed.IsTruncated) return deleted;
  }

  throw new Error("workspace objects remain after one pass");
};

/** The subset of the search client a workspace deletion uses */
type SearchIndexes = {
  index(name: string): {
    deleteDocuments(query: { filter: string }): Promise<unknown>;
  };
};

/**
 * Delete a workspace's projects, tasks and comments from search. Reconciling
 * the index only ever adds documents, so without this they would stay
 * searchable. By filter rather than by id, so a retry after the rows are gone
 * still finds them
 * @param organizationId - Identity provider organization id (validated by the caller)
 * @param client - Search client, or null when search is not configured
 */
export const deleteWorkspaceSearchDocuments = async (
  organizationId: string,
  client: SearchIndexes | null = search,
): Promise<void> => {
  if (!client) return;

  const filter = `organization_id = ${JSON.stringify(organizationId)}`;

  for (const { name } of [
    runaIndexes.projects,
    runaIndexes.tasks,
    runaIndexes.comments,
  ]) {
    await client.index(name).deleteDocuments({ filter });
  }
};

/** Tuples removed per call to the authorization store */
const TUPLE_BATCH = 100;

/**
 * Remove the workspace to project tuples of deleted projects. A failure is
 * queued for durable retry (the rows are already gone, so there is nothing to
 * roll back), never thrown
 * @param organizationId - Identity provider organization id
 * @param projectIds - Ids of the deleted projects
 */
const deleteWorkspaceProjectTuples = async (
  organizationId: string,
  projectIds: string[],
): Promise<void> => {
  for (let i = 0; i < projectIds.length; i += TUPLE_BATCH) {
    const tuples = projectIds.slice(i, i + TUPLE_BATCH).map((projectId) => ({
      user: `workspace:${organizationId}`,
      relation: "workspace",
      object: `project:${projectId}`,
    }));

    const result = await deleteTuples(tuples);

    // Best-effort mode queues the failure itself
    if (!result.success && isTransactionalSyncMode()) {
      await enqueueWardenSync("delete", tuples, result.error);
    }
  }
};

/** What a full workspace deletion removed */
export interface WorkspaceDeletionResult {
  rows: WorkspaceRowsDeleted;
  projects: number;
  objects: number;
}

/**
 * Delete everything Runa keeps for a workspace: its rows (see
 * `deleteWorkspaceRows`), then its project tuples, stored objects and search
 * documents. Throws when objects or search documents could not be removed so
 * the caller retries; a retry deletes no rows and picks up where it stopped
 * @param db - Database to delete from
 * @param organizationId - Identity provider organization id, already validated
 */
export const deleteWorkspace = async (
  db: Database,
  organizationId: string,
): Promise<WorkspaceDeletionResult> => {
  const { projectIds, rows } = await deleteWorkspaceRows(db, organizationId);

  await deleteWorkspaceProjectTuples(organizationId, projectIds);

  const objects = await deleteWorkspaceObjects(organizationId);
  await deleteWorkspaceSearchDocuments(organizationId);

  return { rows, projects: projectIds.length, objects };
};
