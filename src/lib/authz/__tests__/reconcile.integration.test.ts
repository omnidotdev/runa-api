/**
 * The structural reconciler against a real Postgres (requires DATABASE_URL)
 * and a stubbed authorization service. A project tuple that names a workspace
 * other than the project's own grants that workspace access the database no
 * longer backs, so the scheduled run removes it; a tuple for a project that no
 * longer exists grants nothing and is only removed on request
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { eq } from "drizzle-orm";

interface TupleKey {
  user: string;
  relation: string;
  object: string;
}

const deleted: TupleKey[] = [];
const written: TupleKey[] = [];

const actualEnvConfig = await import("lib/config/env.config");
mock.module("lib/config/env.config", () => ({
  ...actualEnvConfig,
  AUTHZ_API_URL: "https://authz.test",
  AUTHZ_SERVICE_KEY: "service-key",
}));

const actualAuthz = await import("lib/authz");
mock.module("lib/authz", () => ({
  ...actualAuthz,
  isAuthzEnabled: () => true,
  writeTuples: async (tuples: TupleKey[]) => {
    written.push(...tuples);
    return { success: true };
  },
  deleteTuples: async (tuples: TupleKey[]) => {
    deleted.push(...tuples);
    return { success: true };
  },
}));

const { dbPool } = await import("lib/db/db");
const { projectColumns, projects } = await import("lib/db/schema");
const { reconcileStructuralTuples } = await import("lib/authz/reconcile");

const ORG = "reconcile-test-org";
const OTHER_ORG = "reconcile-test-other-org";
const GONE_PROJECT = "44444444-4444-4444-8444-444444444444";

let projectId: string;
let pdpTuples: TupleKey[];
const realFetch = globalThis.fetch;

beforeAll(async () => {
  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId: ORG, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Reconciled",
      prefix: "REC",
      slug: `reconciled-${crypto.randomUUID()}`,
      organizationId: ORG,
      projectColumnId: projectColumn!.id,
      columnIndex: "a0",
    })
    .returning();
  projectId = project!.id;

  pdpTuples = [
    {
      user: `organization:${ORG}`,
      relation: "organization",
      object: `workspace:${ORG}`,
    },
    // the project's own workspace
    {
      user: `workspace:${ORG}`,
      relation: "workspace",
      object: `project:${projectId}`,
    },
    // a workspace the project does not belong to
    {
      user: `workspace:${OTHER_ORG}`,
      relation: "workspace",
      object: `project:${projectId}`,
    },
    // a project that no longer exists
    {
      user: `workspace:${ORG}`,
      relation: "workspace",
      object: `project:${GONE_PROJECT}`,
    },
  ];

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ tuples: pdpTuples }), {
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await dbPool.delete(projects).where(eq(projects.organizationId, ORG));
  await dbPool
    .delete(projectColumns)
    .where(eq(projectColumns.organizationId, ORG));
});

const touchesTestRows = (tuple: TupleKey) =>
  tuple.object === `project:${projectId}` ||
  tuple.object === `project:${GONE_PROJECT}` ||
  tuple.object === `workspace:${ORG}`;

describe("reconcileStructuralTuples", () => {
  test("removes a project tuple that names the wrong workspace, by default", async () => {
    deleted.length = 0;
    written.length = 0;

    const result = await reconcileStructuralTuples();

    expect(result.errors).toEqual([]);
    expect(deleted.filter(touchesTestRows)).toEqual([
      {
        user: `workspace:${OTHER_ORG}`,
        relation: "workspace",
        object: `project:${projectId}`,
      },
    ]);
    // the correct tuples were already present
    expect(written.filter(touchesTestRows)).toEqual([]);
  });

  test("removes tuples for missing projects only when asked", async () => {
    deleted.length = 0;

    await reconcileStructuralTuples({ deleteOrphans: true });

    expect(deleted.filter(touchesTestRows)).toContainEqual({
      user: `workspace:${ORG}`,
      relation: "workspace",
      object: `project:${GONE_PROJECT}`,
    });
  });

  test("a dry run removes nothing", async () => {
    deleted.length = 0;

    const result = await reconcileStructuralTuples({ dryRun: true });

    expect(deleted).toEqual([]);
    expect(result.stale).toBe(1);
  });
});
