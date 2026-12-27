/**
 * A deleted workspace's public projects and their tasks stop being readable,
 * run end to end through the executable schema the server ships, against a
 * real Postgres (requires DATABASE_URL). Both read paths are covered: the
 * project list (`projectAuth`) and tasks, which are scoped through the ids of
 * visible projects (`visibleProjectIds`).
 *
 * Two deletions are exercised: one delivered as `organization.deleted` now,
 * which removes the workspace, and one from before that, whose settings row was
 * only marked deleted and whose public project is still stored. A public
 * project of a live workspace stays readable throughout
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { createHmac } from "node:crypto";

import { inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

const TEST_SECRET = "idp-test-deleted-workspace-reads";

const actualEnvConfig = await import("lib/config/env.config");
mock.module("lib/config/env.config", () => ({
  ...actualEnvConfig,
  IDP_WEBHOOK_SECRET: TEST_SECRET,
}));

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const { columns, projectColumns, projects, settings, tasks } = await import(
  "lib/db/schema"
);
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);
const { default: idpWebhook } = await import("lib/idp/webhooks");

const suffix = crypto.randomUUID();
const PURGED_ORG = `purged-${suffix}`;
const LEGACY_ORG = `legacy-deleted-${suffix}`;
const LIVE_ORG = `live-${suffix}`;
const ORGS = [PURGED_ORG, LEGACY_ORG, LIVE_ORG];

const seeded: Record<string, { projectId: string; taskId: string }> = {};

const seedPublicProject = async (organizationId: string) => {
  await dbPool.insert(settings).values({ organizationId });
  const [status] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: `Public ${organizationId}`,
      prefix: "PUB",
      slug: `public-${crypto.randomUUID()}`,
      organizationId,
      projectColumnId: status!.id,
      columnIndex: "a0",
      isPublic: true,
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Todo", projectId: project!.id, index: "a0" })
    .returning();
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: `Task ${organizationId}`,
      description: "",
      projectId: project!.id,
      columnId: column!.id,
      columnIndex: "a0",
    })
    .returning();

  seeded[organizationId] = { projectId: project!.id, taskId: task!.id };
};

beforeAll(async () => {
  for (const organizationId of ORGS) await seedPublicProject(organizationId);

  // Deleted before the purge existed: only the settings row was marked
  await dbPool
    .update(settings)
    .set({ deletedAt: new Date(), deletionReason: "organization_deleted" })
    .where(inArray(settings.organizationId, [LEGACY_ORG]));
});

afterAll(async () => {
  await dbPool.delete(projects).where(inArray(projects.organizationId, ORGS));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, ORGS));
  await dbPool.delete(settings).where(inArray(settings.organizationId, ORGS));
});

const anonymous = async () => {
  const base = await createGraphqlContext({
    request: new Request("http://localhost/graphql"),
  } as Parameters<typeof createGraphqlContext>[0]);
  return { ...base, observer: null, organizations: [], pgSettings: null };
};

const run = async (source: string, variableValues: Record<string, unknown>) => {
  const document = parse(source);
  const errors = validate(schema, document);
  if (errors.length > 0) return { errors } as ExecutionResult;
  return (await execute({
    schema,
    document,
    variableValues,
    contextValue: await anonymous(),
  })) as ExecutionResult;
};

/** Public projects an anonymous caller can list, among the seeded ones */
const readableProjects = async () => {
  const result = await run(
    `query ($ids: [UUID!]!) {
      projects(filter: { rowId: { in: $ids } }) { nodes { rowId } }
    }`,
    { ids: ORGS.map((org) => seeded[org]!.projectId) },
  );
  expect(result.errors).toBeUndefined();
  return (
    (result.data?.projects as { nodes: { rowId: string }[] } | undefined)
      ?.nodes ?? []
  )
    .map((node) => node.rowId)
    .sort();
};

/** Tasks an anonymous caller can list, among the seeded ones */
const readableTasks = async () => {
  const result = await run(
    `query ($ids: [UUID!]!) {
      tasks(filter: { rowId: { in: $ids } }) { nodes { rowId } }
    }`,
    { ids: ORGS.map((org) => seeded[org]!.taskId) },
  );
  expect(result.errors).toBeUndefined();
  return (
    (result.data?.tasks as { nodes: { rowId: string }[] } | undefined)?.nodes ??
    []
  )
    .map((node) => node.rowId)
    .sort();
};

const deliverDeletion = (organizationId: string) => {
  const rawBody = JSON.stringify({
    eventType: "organization.deleted",
    organizationId,
    deletedAt: "2026-12-26T00:00:00.000Z",
    timestamp: "2026-12-26T00:00:00.000Z",
  });
  return idpWebhook.handle(
    new Request("http://localhost/webhooks/idp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-idp-signature": createHmac("sha256", TEST_SECRET)
          .update(rawBody)
          .digest("hex"),
      },
      body: rawBody,
    }),
  );
};

describe("a deleted workspace's public projects", () => {
  test("a workspace deleted before the purge is already unreadable on both paths", async () => {
    expect(await readableProjects()).toEqual(
      [seeded[PURGED_ORG]!.projectId, seeded[LIVE_ORG]!.projectId].sort(),
    );
    expect(await readableTasks()).toEqual(
      [seeded[PURGED_ORG]!.taskId, seeded[LIVE_ORG]!.taskId].sort(),
    );
  });

  test("are unreadable on both paths once organization.deleted arrives", async () => {
    expect((await deliverDeletion(PURGED_ORG)).status).toBe(200);

    expect(await readableProjects()).toEqual([seeded[LIVE_ORG]!.projectId]);
    expect(await readableTasks()).toEqual([seeded[LIVE_ORG]!.taskId]);
  });
});
