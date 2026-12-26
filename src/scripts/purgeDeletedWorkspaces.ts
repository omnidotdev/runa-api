/**
 * One-off backfill: fully delete workspaces that were deleted before
 * `organization.deleted` purged them. Until then the event only marked the
 * workspace's settings row deleted (`deletion_reason = 'organization_deleted'`)
 * and left its projects, tasks and everything else stored. The event is sent
 * only after the identity provider's restore window, so these workspaces are
 * gone for good.
 *
 * DRY RUN BY DEFAULT: lists each such workspace with the number of projects it
 * still holds and deletes nothing. Pass `--apply` to delete each one with the
 * same function the webhook uses (`deleteWorkspace`): rows, project tuples,
 * stored objects and search documents (take a backup first). Idempotent: a
 * workspace already purged is no longer listed.
 *
 * Settings marked deleted for any other reason (for example `orphaned` from
 * the orphan detection job) are reported but never deleted: only the identity
 * provider's own deletion event is final.
 *
 * Usage:
 *   bun purge:deleted-workspaces [--apply]
 */

import { and, count, eq, isNotNull, sql } from "drizzle-orm";

import { dbPool, pgPool } from "lib/db/db";
import { projects, settings } from "lib/db/schema";
import { deleteWorkspace } from "lib/idp/deleteWorkspace";
import { errorSummary } from "lib/idp/errorSummary";

const DELETED_BY_IDP = "organization_deleted";

const main = async () => {
  const apply = process.argv.includes("--apply");

  const deleted = await dbPool
    .select({ organizationId: settings.organizationId })
    .from(settings)
    .where(
      and(
        isNotNull(settings.deletedAt),
        eq(settings.deletionReason, DELETED_BY_IDP),
      ),
    );

  const [others] = await dbPool
    .select({ n: count() })
    .from(settings)
    .where(
      and(
        isNotNull(settings.deletedAt),
        sql`${settings.deletionReason} is distinct from ${DELETED_BY_IDP}`,
      ),
    );

  // biome-ignore lint/suspicious/noConsole: script output
  console.log(
    `${deleted.length} workspace(s) deleted by the identity provider and not yet purged; ${others?.n ?? 0} marked deleted for another reason (left alone)`,
  );

  let failed = 0;

  for (const { organizationId } of deleted) {
    const [held] = await dbPool
      .select({ n: count() })
      .from(projects)
      .where(eq(projects.organizationId, organizationId));

    if (!apply) {
      // biome-ignore lint/suspicious/noConsole: script output
      console.log(`would purge ${organizationId} (${held?.n ?? 0} project(s))`);
      continue;
    }

    try {
      const result = await deleteWorkspace(dbPool, organizationId);
      // biome-ignore lint/suspicious/noConsole: script output
      console.log(`purged ${organizationId}: ${JSON.stringify(result)}`);
    } catch (err) {
      failed++;
      console.error(
        `could not purge ${organizationId}, rerun to retry:`,
        errorSummary(err),
      );
    }
  }

  if (!apply && deleted.length) {
    // biome-ignore lint/suspicious/noConsole: script output
    console.log("dry run, nothing deleted; pass --apply to purge");
  }

  await pgPool.end();
  if (failed) process.exit(1);
};

await main();
