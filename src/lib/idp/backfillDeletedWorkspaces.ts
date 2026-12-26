/**
 * Backfill for workspaces marked deleted before `organization.deleted`
 * purged them.
 *
 * Until then the event only marked the workspace's settings row deleted and
 * left its data stored. A mark is not proof the workspace is gone: before the
 * identity provider fixed failed deletions (2026-11-30), a deletion that
 * failed could leave a live workspace marked. So every marked workspace is
 * checked against the identity provider first, failing closed:
 * - gone, and marked by the identity provider's own deletion event: purged
 *   with the same function the webhook uses (`deleteWorkspace`)
 * - still there: reported, since the read check now hides its projects, and
 *   un-marked
 * - gone but marked for another reason (for example `orphaned`), or the
 *   answer is unknown: reported and left alone
 *
 * Dry run unless `apply` is set. Tombstones of purges already under way
 * (`purge_pending`) belong to the purge sweep and are not touched
 */

import { existsSync, statSync } from "node:fs";

import { and, count, eq, isNotNull, sql } from "drizzle-orm";

import { projects, settings } from "lib/db/schema";
import { PURGE_PENDING_REASON, deleteWorkspace } from "lib/idp/deleteWorkspace";
import { errorSummary } from "lib/idp/errorSummary";

import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "lib/db/schema";
import type { WorkspaceDeletionResult } from "lib/idp/deleteWorkspace";

type Database = NodePgDatabase<typeof schema>;

/** Reason the identity provider's deletion event wrote before purging existed */
const DELETED_BY_IDP_REASON = "organization_deleted";

/** What the backfill decided for one marked workspace */
type BackfillOutcome =
  | "purged"
  | "would_purge"
  | "unmarked"
  | "would_unmark"
  | "unknown_skipped"
  | "gone_other_reason_skipped"
  | "failed";

export interface BackfillEntry {
  organizationId: string;
  reason: string | null;
  projects: number;
  publicProjects: number;
  outcome: BackfillOutcome;
  result?: WorkspaceDeletionResult;
}

export interface BackfillOptions {
  apply: boolean;
  /** Whether the identity provider still has the organization; throws when it cannot tell */
  orgExists: (organizationId: string) => Promise<boolean>;
  /** Full deletion, replaceable in tests */
  purge?: (organizationId: string) => Promise<WorkspaceDeletionResult>;
}

/**
 * Decide, and with `apply` carry out, what happens to every marked workspace
 * @param db - Database to read and change
 * @param options - Mode and identity provider check
 */
export const backfillDeletedWorkspaces = async (
  db: Database,
  {
    apply,
    orgExists,
    purge = (organizationId) => deleteWorkspace(db, organizationId),
  }: BackfillOptions,
): Promise<BackfillEntry[]> => {
  const marked = await db
    .select({
      organizationId: settings.organizationId,
      reason: settings.deletionReason,
    })
    .from(settings)
    .where(
      and(
        isNotNull(settings.deletedAt),
        sql`${settings.deletionReason} is distinct from ${PURGE_PENDING_REASON}`,
      ),
    );

  const entries: BackfillEntry[] = [];

  for (const { organizationId, reason } of marked) {
    const [held] = await db
      .select({
        projects: count(),
        publicProjects: sql<number>`count(*) filter (where ${projects.isPublic})`,
      })
      .from(projects)
      .where(eq(projects.organizationId, organizationId));

    const entry: BackfillEntry = {
      organizationId,
      reason,
      projects: Number(held?.projects ?? 0),
      publicProjects: Number(held?.publicProjects ?? 0),
      outcome: "unknown_skipped",
    };
    entries.push(entry);

    let exists: boolean;
    try {
      exists = await orgExists(organizationId);
    } catch {
      // Fail closed: an unknown answer never purges or un-marks
      continue;
    }

    if (exists) {
      entry.outcome = apply ? "unmarked" : "would_unmark";
      if (apply) {
        await db
          .update(settings)
          .set({ deletedAt: null, deletionReason: null })
          .where(
            and(
              eq(settings.organizationId, organizationId),
              sql`${settings.deletionReason} is distinct from ${PURGE_PENDING_REASON}`,
            ),
          );
      }
      continue;
    }

    if (reason !== DELETED_BY_IDP_REASON) {
      entry.outcome = "gone_other_reason_skipped";
      continue;
    }

    if (!apply) {
      entry.outcome = "would_purge";
      continue;
    }

    try {
      entry.result = await purge(organizationId);
      entry.outcome = "purged";
    } catch (err) {
      entry.outcome = "failed";
      console.error(
        `could not purge ${organizationId}, rerun to retry:`,
        errorSummary(err),
      );
    }
  }

  return entries;
};

/** What `--apply` needs before it may delete anything */
export interface ApplyRequirements {
  backupPath: string | undefined;
  storageConfigured: boolean;
  searchConfigured: boolean;
  authzConfigured: boolean;
}

/**
 * Reasons `--apply` must be refused: without storage, search or the
 * authorization store configured, a purge would drop the rows and leave the
 * workspace's objects, documents or tuples behind for good, and without a
 * backup nothing it deletes could be restored
 * @returns The problems found; empty when applying may go ahead
 */
export const applyBlockers = ({
  backupPath,
  storageConfigured,
  searchConfigured,
  authzConfigured,
}: ApplyRequirements): string[] => {
  const blockers: string[] = [];

  if (!backupPath) {
    blockers.push("--backup <path> is required with --apply");
  } else if (!existsSync(backupPath) || !statSync(backupPath).isFile()) {
    blockers.push(`backup ${backupPath} does not exist`);
  } else if (statSync(backupPath).size === 0) {
    blockers.push(`backup ${backupPath} is empty`);
  }

  if (!storageConfigured) blockers.push("object storage is not configured");
  if (!searchConfigured) blockers.push("search is not configured");
  if (!authzConfigured)
    blockers.push("the authorization store is not configured");

  return blockers;
};
