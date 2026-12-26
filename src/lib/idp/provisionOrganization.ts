/**
 * Organization provisioning.
 *
 * Ensures an organization has the baseline resources Runa needs to be usable:
 * the default project columns and a settings row. This is idempotent and safe
 * to call from any access path (the IDP webhook, or lazily during request auth).
 *
 * Lazy provisioning exists because organization creation events are delivered
 * out-of-band (Gatekeeper -> Vortex) and may never reach this service. Rather
 * than depend on event delivery, we self-heal on first access so any org a user
 * can reach is always provisioned.
 */

import { eq } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";

import { dbPool } from "lib/db/db";
import { projectColumns, settings } from "lib/db/schema";
import { errorSummary } from "lib/idp/errorSummary";

// Moon-phase icons matching the board's default task columns (see
// DefaultColumns.plugin). Icons use the `emoji:` provider prefix required by the
// client icon parser (a bare emoji renders nothing).
/** Default project columns provisioned for every organization. */
const DEFAULT_PROJECT_COLUMNS = [
  { icon: "emoji:🌒", title: "Planned" },
  { icon: "emoji:🌓", title: "In Progress" },
  { icon: "emoji:🌕", title: "Completed" },
] as const;

/**
 * Organizations already provisioned in this process lifetime. Keeps the lazy
 * path on hot requests effectively free after the first hit. Only populated on
 * a fully successful pass so failures are retried.
 */
const provisionedOrgs = new Set<string>();

/**
 * Ensure an organization has its default project columns and settings row.
 *
 * Idempotent (relies on unique constraints + `onConflictDoNothing`) and
 * non-fatal: a failure is logged and the org is left uncached so the next
 * access retries. Never throws.
 *
 * A deleted workspace is never provisioned again: its settings row is kept
 * as a tombstone (`deleted_at` set) while it is purged, and an access that
 * still names it (an event replayed late, or a token issued before the
 * deletion) must not bring back columns for it.
 */
export async function ensureOrganizationProvisioned(
  organizationId: string,
): Promise<void> {
  if (provisionedOrgs.has(organizationId)) return;

  try {
    // Settings first: the row is the workspace's tombstone once it is deleted
    await dbPool
      .insert(settings)
      .values({ organizationId })
      .onConflictDoNothing();

    const [row] = await dbPool
      .select({ deletedAt: settings.deletedAt })
      .from(settings)
      .where(eq(settings.organizationId, organizationId));

    if (row?.deletedAt) {
      console.warn(`Not provisioning deleted organization ${organizationId}`);
      return;
    }

    const indices = generateNKeysBetween(
      null,
      null,
      DEFAULT_PROJECT_COLUMNS.length,
    );

    await dbPool
      .insert(projectColumns)
      .values(
        DEFAULT_PROJECT_COLUMNS.map((col, i) => ({
          organizationId,
          icon: col.icon,
          title: col.title,
          index: indices[i]!,
        })),
      )
      .onConflictDoNothing();
  } catch (err) {
    console.error(
      `Failed to provision organization ${organizationId}:`,
      errorSummary(err),
    );
    return;
  }

  provisionedOrgs.add(organizationId);
}
