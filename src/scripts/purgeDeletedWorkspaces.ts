/**
 * One-off backfill: finish workspaces marked deleted before
 * `organization.deleted` purged them (see `lib/idp/backfillDeletedWorkspaces`).
 * Each marked workspace is checked against the identity provider first; one
 * that is gone and was marked by its deletion event is purged, one that still
 * exists is un-marked (the read check would otherwise hide its projects), and
 * anything uncertain is reported and left alone.
 *
 * DRY RUN BY DEFAULT: reports what it would do and changes nothing. `--apply`
 * carries it out, and is refused unless object storage, search and the
 * authorization store are configured and `--backup <path>` names an existing,
 * non-empty backup of the database.
 *
 * Usage:
 *   bun purge:deleted-workspaces [--apply --backup <path>]
 */

import { isAuthzEnabled } from "lib/authz";
import { S3_BUCKET, isSearchEnabled } from "lib/config/env.config";
import { dbPool, pgPool } from "lib/db/db";
import {
  applyBlockers,
  backfillDeletedWorkspaces,
} from "lib/idp/backfillDeletedWorkspaces";
import { validateOrgExists } from "lib/idp/validateOrg";
import { s3 } from "lib/media/s3Client";

const main = async () => {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const backupIndex = args.indexOf("--backup");
  const backupPath = backupIndex >= 0 ? args[backupIndex + 1] : undefined;

  if (apply) {
    const blockers = applyBlockers({
      backupPath,
      storageConfigured: !!s3 && !!S3_BUCKET,
      searchConfigured: isSearchEnabled,
      authzConfigured: isAuthzEnabled(),
    });

    if (blockers.length) {
      for (const blocker of blockers)
        console.error(`refusing --apply: ${blocker}`);
      await pgPool.end();
      process.exit(1);
    }
  }

  const entries = await backfillDeletedWorkspaces(dbPool, {
    apply,
    orgExists: validateOrgExists,
  });

  for (const entry of entries) {
    // biome-ignore lint/suspicious/noConsole: script output
    console.log(JSON.stringify(entry));
  }

  const tally = entries.reduce<Record<string, number>>((acc, { outcome }) => {
    acc[outcome] = (acc[outcome] ?? 0) + 1;
    return acc;
  }, {});

  // biome-ignore lint/suspicious/noConsole: script output
  console.log(
    `${entries.length} marked workspace(s): ${JSON.stringify(tally)}${apply ? "" : " (dry run, nothing changed; pass --apply --backup <path> to carry it out)"}`,
  );

  await pgPool.end();
  if (tally.failed) process.exit(1);
};

await main();
