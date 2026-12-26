import { beforeEach, describe, expect, it, mock, spyOn } from "bun:test";

/**
 * Records inserts made through the fake db so tests can assert what would be
 * written. `shouldThrow` simulates a transient db failure.
 */
const inserts: Array<{ rows: unknown }> = [];
let shouldThrow = false;
/** Organizations whose settings row is a deletion tombstone */
const tombstoned = new Set<string>();
let lastSettingsOrg = "";

const fakeDb = {
  select: () => ({
    from: () => ({
      where: () =>
        Promise.resolve(
          tombstoned.has(lastSettingsOrg) ? [{ deletedAt: new Date() }] : [],
        ),
    }),
  }),
  insert: () => ({
    values: (rows: unknown) => ({
      onConflictDoNothing: () => {
        if (shouldThrow) return Promise.reject(new Error("db unavailable"));
        if (!Array.isArray(rows))
          lastSettingsOrg = (rows as { organizationId: string }).organizationId;
        inserts.push({ rows });
        return Promise.resolve();
      },
    }),
  }),
};

mock.module("lib/db/db", () => ({
  dbPool: fakeDb,
  pgPool: { end: async () => {} },
}));

const { MARKED_ORG_CACHE_TTL_MS, ensureOrganizationProvisioned } = await import(
  "lib/idp/provisionOrganization"
);

describe("ensureOrganizationProvisioned", () => {
  beforeEach(() => {
    inserts.length = 0;
    shouldThrow = false;
    tombstoned.clear();
  });

  it("provisions the three default project columns and a settings row", async () => {
    await ensureOrganizationProvisioned("org-fresh");

    expect(inserts).toHaveLength(2);

    // First insert: settings row (the tombstone check reads it)
    expect(inserts[0]!.rows).toEqual({ organizationId: "org-fresh" });

    // Second insert: default project columns
    const columns = inserts[1]!.rows as Array<{
      organizationId: string;
      title: string;
      icon: string;
      index: string;
    }>;
    expect(columns).toHaveLength(3);
    expect(columns.map((c) => c.title)).toEqual([
      "Planned",
      "In Progress",
      "Completed",
    ]);
    // every column belongs to the org and has an ordering index
    expect(columns.every((c) => c.organizationId === "org-fresh")).toBe(true);
    expect(columns.every((c) => typeof c.index === "string" && c.index)).toBe(
      true,
    );
  });

  it("never provisions a deleted workspace again", async () => {
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    tombstoned.add("org-deleted");

    await ensureOrganizationProvisioned("org-deleted");

    // only the no-op settings insert; no columns come back
    expect(inserts).toHaveLength(1);
    expect(Array.isArray(inserts[0]!.rows)).toBe(false);
    warnSpy.mockRestore();

    // and it is not cached as provisioned: the refusal is remembered briefly,
    // so a hot request path does not query (or warn) again for a while
    inserts.length = 0;
    await ensureOrganizationProvisioned("org-deleted");
    expect(inserts).toHaveLength(0);
  });

  it("forgets a refusal quickly, so an un-marked workspace is provisioned again", async () => {
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    const realNow = Date.now;
    try {
      tombstoned.add("org-unmarked");
      await ensureOrganizationProvisioned("org-unmarked");
      expect(inserts).toHaveLength(1);

      tombstoned.delete("org-unmarked");
      inserts.length = 0;
      Date.now = () => realNow() + MARKED_ORG_CACHE_TTL_MS + 1;
      await ensureOrganizationProvisioned("org-unmarked");
      expect(inserts).toHaveLength(2);
    } finally {
      Date.now = realNow;
      warnSpy.mockRestore();
    }
  });

  it("keeps the refusal window short", () => {
    // A purge or un-mark must take effect within about a minute
    expect(MARKED_ORG_CACHE_TTL_MS).toBeLessThanOrEqual(60_000);
  });

  it("is idempotent: a second call for the same org does not re-insert", async () => {
    await ensureOrganizationProvisioned("org-cached");
    expect(inserts).toHaveLength(2);

    inserts.length = 0;
    await ensureOrganizationProvisioned("org-cached");
    expect(inserts).toHaveLength(0);
  });

  it("never throws and retries after a transient failure", async () => {
    const errorSpy = spyOn(console, "error").mockImplementation(() => {});
    shouldThrow = true;
    // Must not reject even though the db errors
    await ensureOrganizationProvisioned("org-flaky");
    expect(inserts).toHaveLength(0);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();

    // A failed pass is not cached, so a later access retries successfully
    shouldThrow = false;
    await ensureOrganizationProvisioned("org-flaky");
    expect(inserts).toHaveLength(2);
  });
});
