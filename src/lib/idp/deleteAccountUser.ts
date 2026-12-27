import { recordDeletedIdentity } from "@omnidotdev/providers/deleted-identity";
import { eq } from "drizzle-orm";

import { isUuid } from "lib/accountExport/accountExportAuth";
import { users } from "lib/db/schema";

import type { dbPool } from "lib/db/db";

/**
 * Record a Gatekeeper account as deleted and delete its local user, in one
 * transaction. Foreign keys take the account's own rows (assignments,
 * reactions, preferences, feed tokens, queued digests) with the user and
 * detach the content it authored.
 *
 * The record comes first: it takes the account's identity lock before any row
 * lock, so a request creating the user (`upsertActiveUser`) either commits
 * before the user is read here, and is deleted, or waits and is refused. No
 * transaction takes that lock while holding rows, so it adds no deadlock.
 * `deleteWorkspaceRows` never takes it. An account Runa never saw is recorded
 * too. Idempotent, since the identity provider sends `user.deleted` twice
 * @param db - Database to delete from
 * @param identityProviderId - The deleted account's Gatekeeper id
 * @returns The deleted local user's id, or null when there was none
 */
export const deleteAccountUser = (
  db: typeof dbPool,
  identityProviderId: string,
): Promise<string | null> =>
  db.transaction(
    async (tx) => {
      await recordDeletedIdentity(tx, identityProviderId);

      // Accounts are stored by uuid, so any other id has no user (and would
      // fail the uuid comparison, undoing the record)
      if (!isUuid(identityProviderId)) return null;

      const [deleted] = await tx
        .delete(users)
        .where(eq(users.identityProviderId, identityProviderId))
        .returning({ id: users.id });

      return deleted?.id ?? null;
    },
    // The identity lock needs it, whatever the database default
    { isolationLevel: "read committed" },
  );
