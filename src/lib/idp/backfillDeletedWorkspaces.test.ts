import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { applyBlockers } from "./backfillDeletedWorkspaces";

const dir = mkdtempSync(join(tmpdir(), "runa-backfill-"));
const backup = join(dir, "runa.sql");
const empty = join(dir, "empty.sql");
writeFileSync(backup, "-- dump\n");
writeFileSync(empty, "");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ready = {
  backupPath: backup,
  storageConfigured: true,
  searchConfigured: true,
  authzConfigured: true,
};

describe("applyBlockers", () => {
  test("allows --apply with a backup and every integration configured", () => {
    expect(applyBlockers(ready)).toEqual([]);
  });

  test("requires a backup that exists and is not empty", () => {
    expect(applyBlockers({ ...ready, backupPath: undefined })).toHaveLength(1);
    expect(
      applyBlockers({ ...ready, backupPath: join(dir, "missing.sql") }),
    ).toHaveLength(1);
    expect(applyBlockers({ ...ready, backupPath: empty })).toHaveLength(1);
    expect(applyBlockers({ ...ready, backupPath: dir })).toHaveLength(1);
  });

  test("refuses while storage, search or the authorization store is missing", () => {
    expect(applyBlockers({ ...ready, storageConfigured: false })).toHaveLength(
      1,
    );
    expect(applyBlockers({ ...ready, searchConfigured: false })).toHaveLength(
      1,
    );
    expect(applyBlockers({ ...ready, authzConfigured: false })).toHaveLength(1);
  });
});
