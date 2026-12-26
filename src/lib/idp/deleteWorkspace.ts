/**
 * Deletion of a workspace whose identity-provider organization is gone.
 *
 * `organization.deleted` is final: the identity provider sends it only after
 * its own restore window has passed, so nothing here is kept for a grace
 * period. Everything Runa holds for the workspace is removed: its rows in the
 * database, its objects in storage, its search documents, and its tuples in
 * the authorization store.
 *
 * The rows go in one transaction, which leaves the workspace's settings row
 * behind as a tombstone (`deletion_reason = 'purge_pending'`). The tombstone
 * hides the workspace from every read path, stops it being provisioned again,
 * and records that its objects and search documents may still exist. It is
 * removed only once those are gone; until then the sweep
 * (`sweepPendingWorkspacePurges`) retries. Every step is idempotent, so a
 * redelivery or a sweep pass finishes the job and deletes nothing twice
 */

import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { and, eq, getTableName, inArray, lt, sql } from "drizzle-orm";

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
  notificationDigestQueue,
  productProjectGrant,
  projectColumns,
  projectLabels,
  projectMedia,
  projects,
  settings,
  webhookDelivery,
  webhookEndpoint,
} from "lib/db/schema";
import { errorSummary } from "lib/idp/errorSummary";
import { s3 } from "lib/media/s3Client";
import { runaIndexes, search } from "lib/search/client";

import type { S3Client } from "@aws-sdk/client-s3";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "lib/db/schema";

type Database = NodePgDatabase<typeof schema>;

/** Reason on the settings tombstone of a workspace whose purge is unfinished */
export const PURGE_PENDING_REASON = "purge_pending";

/** Rows removed per table, keyed by table name */
type WorkspaceRowsDeleted = Record<string, number>;

/** What a workspace's row deletion removed */
export interface WorkspaceDeletion {
  /** Ids of the projects that were deleted (their tuples are removed too) */
  projectIds: string[];
  /** Rows removed per root table; cascades remove the rows under them */
  rows: WorkspaceRowsDeleted;
}

/**
 * Tables keyed by `organization_id` that are deleted directly, in lock order.
 * Everything else a workspace owns hangs off these by a cascading foreign key
 * (a project takes its columns, tasks, comments, reactions, assignees,
 * attachments, labels, links, media, preferences and feed tokens), except
 * outbound webhook deliveries, which are keyed by endpoint and deleted first.
 * `settings` comes last and is kept as the tombstone
 */
const WORKSPACE_TABLES = [
  webhookEndpoint,
  productProjectGrant,
  calendarFeedToken,
  notificationDigestQueue,
  projects,
  attachments,
  projectMedia,
  labels,
  projectLabels,
  projectColumns,
  apiToken,
] as const;

/**
 * Every table with an `organization_id` column the deletion covers. A guard
 * test fails when the schema has one this list does not name
 */
export const PURGED_ORGANIZATION_TABLES: string[] = [
  ...WORKSPACE_TABLES.map((table) => getTableName(table)),
  getTableName(settings),
];

/** Postgres error codes worth retrying the whole transaction for */
const RETRYABLE_CODES = new Set([
  // deadlock_detected
  "40P01",
  // serialization_failure
  "40001",
]);

const MAX_ATTEMPTS = 3;

/**
 * Delete every row Runa keeps for a workspace, in one transaction, and leave
 * its settings row as the purge tombstone.
 *
 * Locks are taken in one fixed order (the settings row first, as the
 * workspace's mutex, then the tables in `WORKSPACE_TABLES` order), so two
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
        let projectIds: string[] = [];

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

        for (const table of WORKSPACE_TABLES) {
          const deleted = await tx
            .delete(table)
            .where(eq(table.organizationId, organizationId))
            .returning({ id: table.id });

          rows[getTableName(table)] = deleted.length;
          if (table === projects) projectIds = deleted.map((row) => row.id);
        }

        // The tombstone: created when the workspace never had settings, and
        // re-marked pending when an earlier deletion only marked it
        await tx
          .insert(settings)
          .values({
            organizationId,
            deletedAt: new Date(),
            deletionReason: PURGE_PENDING_REASON,
          })
          .onConflictDoUpdate({
            target: settings.organizationId,
            set: {
              deletedAt: sql`coalesce(${settings.deletedAt}, now())`,
              deletionReason: PURGE_PENDING_REASON,
              updatedAt: sql`now()`,
            },
          });

        return { projectIds, rows };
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

/** Remove the tombstone once nothing of the workspace is left anywhere */
const removeTombstone = (db: Database, organizationId: string) =>
  db
    .delete(settings)
    .where(
      and(
        eq(settings.organizationId, organizationId),
        eq(settings.deletionReason, PURGE_PENDING_REASON),
      ),
    );

/** Pages of up to 1000 keys listed per pass before handing over to a retry */
const MAX_LIST_PAGES = 100;

/**
 * Delete every stored object of a workspace: attachments, their thumbnails,
 * and project avatars and backgrounds, all of which live under
 * `runa/<organizationId>/`. Throws when an object could not be deleted or more
 * remain than one pass covers, so the purge is retried; objects already gone
 * are not an error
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
    deleteDocuments(query: { filter: string }): Promise<{ taskUid: number }>;
  };
  waitForTask(taskUid: number, timeoutMs?: number): Promise<{ status: string }>;
};

/** How long to wait for search to finish each deletion */
const SEARCH_TASK_TIMEOUT_MS = 10_000;

/**
 * Delete a workspace's projects, tasks and comments from search, and wait for
 * search to finish each deletion. Reconciling the index only ever adds
 * documents, so without this they would stay searchable. By filter rather than
 * by id, so a retry after the rows are gone still finds them. Throws when a
 * deletion fails or does not finish in time, so the purge is retried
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
    const { taskUid } = await client.index(name).deleteDocuments({ filter });
    const task = await client.waitForTask(taskUid, SEARCH_TASK_TIMEOUT_MS);

    if (task.status !== "succeeded") {
      throw new Error("search documents not deleted", {
        cause: { code: task.status },
      });
    }
  }
};

/** Tuples removed per call to the authorization store */
const TUPLE_BATCH = 100;

/**
 * Remove the workspace's tuples: its organization to workspace link and the
 * workspace to project link of each deleted project. A failure is queued for
 * durable retry (the rows are already gone, so there is nothing to roll
 * back), never thrown
 * @param organizationId - Identity provider organization id
 * @param projectIds - Ids of the deleted projects
 */
const deleteWorkspaceTuples = async (
  organizationId: string,
  projectIds: string[],
): Promise<void> => {
  const tuples = [
    {
      user: `organization:${organizationId}`,
      relation: "organization",
      object: `workspace:${organizationId}`,
    },
    ...projectIds.map((projectId) => ({
      user: `workspace:${organizationId}`,
      relation: "workspace",
      object: `project:${projectId}`,
    })),
  ];

  for (let i = 0; i < tuples.length; i += TUPLE_BATCH) {
    const batch = tuples.slice(i, i + TUPLE_BATCH);
    const result = await deleteTuples(batch);

    // Best-effort mode queues the failure itself
    if (!result.success && isTransactionalSyncMode()) {
      await enqueueWardenSync("delete", batch, result.error);
    }
  }
};

/** What a full workspace deletion removed */
export interface WorkspaceDeletionResult {
  rows: WorkspaceRowsDeleted;
  projects: number;
  objects: number;
}

/** Storage and search steps, replaceable in tests */
export interface WorkspaceDeletionSteps {
  deleteObjects?: (organizationId: string) => Promise<number>;
  deleteSearchDocuments?: (organizationId: string) => Promise<void>;
}

/**
 * Delete everything Runa keeps for a workspace: its rows (see
 * `deleteWorkspaceRows`), its tuples, stored objects and search documents,
 * then its tombstone. Throws when objects or search documents could not be
 * removed; the tombstone then stays, so a redelivery or the sweep retries
 * @param db - Database to delete from
 * @param organizationId - Identity provider organization id, already validated
 * @param steps - Storage and search steps (defaults to the configured clients)
 */
export const deleteWorkspace = async (
  db: Database,
  organizationId: string,
  {
    deleteObjects = deleteWorkspaceObjects,
    deleteSearchDocuments = deleteWorkspaceSearchDocuments,
  }: WorkspaceDeletionSteps = {},
): Promise<WorkspaceDeletionResult> => {
  const { projectIds, rows } = await deleteWorkspaceRows(db, organizationId);

  // Only on the pass that deleted the workspace: a repeat would ask the
  // authorization store to delete tuples that are already gone
  const deletedAny = Object.values(rows).some((count) => count > 0);
  if (deletedAny) await deleteWorkspaceTuples(organizationId, projectIds);

  const objects = await deleteObjects(organizationId);
  await deleteSearchDocuments(organizationId);

  await removeTombstone(db, organizationId);

  return { rows, projects: projectIds.length, objects };
};

/** How long a tombstone is left to the delivery that wrote it before the sweep takes it */
const PURGE_LEASE_MS = 10 * 60 * 1000;

/** Workspaces finished per sweep pass */
const PURGE_SWEEP_BATCH = 10;

/**
 * Finish workspace purges whose objects or search documents could not be
 * removed when the workspace was deleted. Claims a bounded batch of
 * tombstones not touched for the lease (bumping `updated_at`, so another
 * replica's pass skips them), then runs the full deletion for each. A failure
 * is logged and retried on a later pass
 * @param db - Database to sweep
 * @param steps - Storage and search steps (defaults to the configured clients)
 * @returns Number of workspaces finished
 */
export const sweepPendingWorkspacePurges = async (
  db: Database,
  steps: WorkspaceDeletionSteps = {},
  { now = Date.now(), limit = PURGE_SWEEP_BATCH } = {},
): Promise<number> => {
  const staleBefore = new Date(now - PURGE_LEASE_MS).toISOString();

  const due = db
    .select({ id: settings.id })
    .from(settings)
    .where(
      and(
        eq(settings.deletionReason, PURGE_PENDING_REASON),
        lt(settings.updatedAt, staleBefore),
      ),
    )
    .limit(limit)
    .for("update", { skipLocked: true });

  const claimed = await db
    .update(settings)
    .set({ updatedAt: sql`now()` })
    .where(inArray(settings.id, due))
    .returning({ organizationId: settings.organizationId });

  let finished = 0;

  for (const { organizationId } of claimed) {
    try {
      await deleteWorkspace(db, organizationId, steps);
      finished++;
    } catch (err) {
      console.warn(
        `[Workspace purge] Could not finish ${organizationId}, will retry:`,
        errorSummary(err),
      );
    }
  }

  return finished;
};

/** How often the purge sweep runs */
const PURGE_SWEEP_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Run the purge sweep now and then on an interval, in process. Every replica
 * runs it; claims keep two passes off the same workspace. The timer never
 * holds the process open
 * @returns A function that stops the sweep
 */
export const startWorkspacePurgeSweep = (
  sweep: () => Promise<number>,
  intervalMs: number = PURGE_SWEEP_INTERVAL_MS,
): (() => void) => {
  const run = () =>
    sweep()
      .then((finished) => {
        if (finished > 0)
          // biome-ignore lint/suspicious/noConsole: sweep logging
          console.log(`[Workspace purge] Finished ${finished} workspace(s)`);
      })
      .catch((err) =>
        console.warn("[Workspace purge] Sweep failed:", errorSummary(err)),
      );

  void run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();

  return () => clearInterval(timer);
};
