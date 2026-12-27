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
 * How long a refusal for a marked-deleted workspace is remembered. Short, so
 * an un-marked workspace is provisioned again within a minute, while a hot
 * request path for a marked one pays its two queries and warning at most once
 * a minute per process instead of on every request
 */
export const MARKED_ORG_CACHE_TTL_MS = 60_000;

/** Marked-deleted workspaces refused recently, with when to check again */
const markedOrgs = new Map<string, number>();

/**
 * Ensure an organization has its default project columns and settings row.
 *
 * Idempotent (relies on unique constraints + `onConflictDoNothing`) and
 * non-fatal: a failure is logged and the org is left uncached so the next
 * access retries. Never throws.
 *
 * A workspace whose settings row is marked deleted (`deleted_at` set) is
 * refused: the mark is the tombstone of a purge still under way, or a
 * deletion from before workspaces were purged, and a late event or a request
 * still carrying the workspace claim must not bring back columns for it. The
 * refusal holds only while the mark exists: once a purge finishes it removes
 * the row, and a request after that would provision the workspace afresh.
 * Nothing should still name it by then, since the identity provider sends the
 * deletion only after its 30-day restore window. A refusal is cached for
 * `MARKED_ORG_CACHE_TTL_MS`.
 */
export async function ensureOrganizationProvisioned(
  organizationId: string,
): Promise<void> {
  if (provisionedOrgs.has(organizationId)) return;

  const now = Date.now();
  if ((markedOrgs.get(organizationId) ?? 0) > now) return;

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
      markedOrgs.set(organizationId, now + MARKED_ORG_CACHE_TTL_MS);
      console.warn(`Not provisioning deleted organization ${organizationId}`);
      return;
    }

    markedOrgs.delete(organizationId);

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
