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
import { and, asc, eq, getTableName, inArray, lt, sql } from "drizzle-orm";

import { opsAlert } from "lib/alerts/opsAlert";
import { isAuthzEnabled } from "lib/authz";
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
  wardenSyncQueue,
  webhookDelivery,
  webhookEndpoint,
} from "lib/db/schema";
import { errorSummary } from "lib/idp/errorSummary";
import { s3 } from "lib/media/s3Client";
import { runaIndexes, search } from "lib/search/client";

import type { S3Client } from "@aws-sdk/client-s3";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { OpsAlert, OpsAlertOutcome } from "lib/alerts/opsAlert";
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

/** Tuples staged per sync queue row */
const TUPLE_BATCH = 100;

/**
 * The workspace's tuples in the authorization store: its organization to
 * workspace link and the workspace to project link of each deleted project
 */
const workspaceTuples = (organizationId: string, projectIds: string[]) => [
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
 * The workspace's tuples are removed through the authorization sync queue:
 * their deletion is staged in the same transaction, so it cannot be lost if
 * the process dies after the rows are gone, and the queue's poller delivers
 * and retries it. Staged only on the pass that deleted the workspace, and only
 * when an authorization store is configured (`stageTuples`).
 *
 * `row_security` is switched off for the transaction. Runa does not enable
 * row-level security today; if a table ever gains it, Postgres then refuses
 * the statement instead of silently filtering it to zero rows, which would
 * read as a successful deletion while deleting nothing
 * @param db - Database to delete from
 * @param organizationId - Identity provider organization id
 * @param stageTuples - Whether to stage the tuple deletions (default: when an authorization store is configured)
 */
export const deleteWorkspaceRows = async (
  db: Database,
  organizationId: string,
  stageTuples: boolean = isAuthzEnabled(),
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

        const deletedAny = Object.values(rows).some((count) => count > 0);
        if (stageTuples && deletedAny) {
          const tuples = workspaceTuples(organizationId, projectIds);
          for (let i = 0; i < tuples.length; i += TUPLE_BATCH) {
            await tx.insert(wardenSyncQueue).values({
              operation: "delete",
              payload: tuples.slice(i, i + TUPLE_BATCH),
            });
          }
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
              // `excluded` carries the UTC time inserted above; `deleted_at`
              // has no time zone, so now() would follow the session's
              deletedAt: sql`coalesce(${settings.deletedAt}, excluded.deleted_at)`,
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
  waitForTask(
    taskUid: number,
    timeoutMs?: number,
  ): Promise<{ status: string; error?: { code?: string } | null }>;
};

/** An index that does not exist holds no documents, so there is nothing to delete */
const INDEX_NOT_FOUND = "index_not_found";

/** The Meilisearch error code of a thrown search error */
const searchErrorCode = (err: unknown): unknown =>
  (err as { code?: unknown; cause?: { code?: unknown } } | null)?.code ??
  (err as { cause?: { code?: unknown } } | null)?.cause?.code;

/** How long to wait for search to finish each deletion */
const SEARCH_TASK_TIMEOUT_MS = 10_000;

/**
 * Delete a workspace's projects, tasks and comments from search, and wait for
 * search to finish each deletion. Reconciling the index only ever adds
 * documents, so without this they would stay searchable. By filter rather than
 * by id, so a retry after the rows are gone still finds them. An index that
 * does not exist counts as done. Throws when a deletion fails or does not
 * finish in time, so the purge is retried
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
    let taskUid: number;
    try {
      ({ taskUid } = await client.index(name).deleteDocuments({ filter }));
    } catch (err) {
      if (searchErrorCode(err) === INDEX_NOT_FOUND) continue;
      throw err;
    }

    const task = await client.waitForTask(taskUid, SEARCH_TASK_TIMEOUT_MS);

    if (task.status === "failed" && task.error?.code === INDEX_NOT_FOUND)
      continue;

    if (task.status !== "succeeded") {
      throw new Error("search documents not deleted", {
        cause: { code: task.status },
      });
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
 * Delete everything Runa keeps for a workspace: its rows and tuples (see
 * `deleteWorkspaceRows`), its stored objects and search documents, then its
 * tombstone. Throws when objects or search documents could not be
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
    .orderBy(asc(settings.updatedAt))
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

/** A purge still pending after this long is reported to the operators */
export const PURGE_STALL_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Report workspaces whose purge has been pending for more than a day: one
 * error log line per pass, and an email to the operators through the
 * alerter, which sends at most once a day however many passes find it
 * @param db - Database to check
 * @param alert - Operator alerter (throttled; defaults to the app's)
 * @returns Number of stalled purges
 */
export const reportStalledWorkspacePurges = async (
  db: Database,
  alert: (alert: OpsAlert) => Promise<OpsAlertOutcome> = opsAlert,
  now: number = Date.now(),
): Promise<number> => {
  const stalledBefore = new Date(now - PURGE_STALL_AFTER_MS);

  const stalled = await db
    .select({
      organizationId: settings.organizationId,
      deletedAt: settings.deletedAt,
    })
    .from(settings)
    .where(
      and(
        eq(settings.deletionReason, PURGE_PENDING_REASON),
        lt(settings.deletedAt, stalledBefore),
      ),
    )
    .orderBy(asc(settings.deletedAt));

  if (!stalled.length) return 0;

  const lines = stalled.map(({ organizationId, deletedAt }) => {
    const hours = deletedAt
      ? Math.floor((now - new Date(deletedAt).getTime()) / 3_600_000)
      : 0;
    return `${organizationId}: purge pending for ${hours}h`;
  });

  console.error(
    `[Workspace purge] ${stalled.length} deleted workspace(s) not fully purged after a day: ${lines.join("; ")}`,
  );

  await alert({
    key: "workspace-purge-stuck",
    subject: `Runa: ${stalled.length} deleted workspace(s) not fully purged`,
    lines: [
      "These deleted workspaces still have stored files or search documents Runa could not remove. The purge sweep keeps retrying; check object storage and search.",
      ...lines,
    ],
  });

  return stalled.length;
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
