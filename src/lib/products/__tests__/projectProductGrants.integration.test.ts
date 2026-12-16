/**
 * Project settings' connected products, through the executable schema the
 * server ships, against a real Postgres (requires DATABASE_URL). Authorization
 * is not configured here (every Warden check passes outside production), so
 * these cover what the plugin itself refuses: an anonymous caller, and a
 * workspace API token reaching another workspace's project
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

// API tokens are only accepted when the flag is on; set it before the config
// module is first loaded
process.env.ACCEPT_API_TOKENS = "true";

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const {
  apiToken,
  columns,
  productProjectGrant,
  projectColumns,
  projects,
  users,
} = await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);
const { createApiToken } = await import("lib/tokens/apiTokens");

const ORG_A = `settings-grants-a-${randomUUID()}`;
const ORG_B = `settings-grants-b-${randomUUID()}`;

let viewer: typeof users.$inferSelect;
let tokenA: string;
const board: Record<string, { projectId: string; grantId: string }> = {};

const seed = async (organizationId: string) => {
  const [status] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Fixes",
      prefix: "FIX",
      slug: `fixes-${randomUUID()}`,
      organizationId,
      projectColumnId: status!.id,
      columnIndex: "a0",
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Inbox", projectId: project!.id, index: "a0" })
    .returning();
  const [grant] = await dbPool
    .insert(productProjectGrant)
    .values({
      organizationId,
      projectId: project!.id,
      columnId: column!.id,
      product: "halcyon",
      grantedBy: viewer.identityProviderId,
    })
    .returning();
  return { projectId: project!.id, grantId: grant!.id };
};

beforeAll(async () => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: randomUUID(),
      name: "Admin of both",
      email: `${randomUUID()}@example.com`,
    })
    .returning();
  viewer = user!;
  board.a = await seed(ORG_A);
  board.b = await seed(ORG_B);
  ({ secret: tokenA } = await createApiToken({
    organizationId: ORG_A,
    name: "Integration",
    scopes: ["project:read", "project:write"],
    createdBy: viewer.identityProviderId,
  }));
});

afterAll(async () => {
  const orgs = [ORG_A, ORG_B];
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
  await dbPool.delete(apiToken).where(inArray(apiToken.organizationId, orgs));
  await dbPool.delete(users).where(eq(users.id, viewer.id));
});

const contextFor = async (opts: {
  bearer?: string;
  observer: typeof users.$inferSelect | null;
}) => {
  const request = new Request("http://localhost/graphql", {
    headers: opts.bearer ? { authorization: `Bearer ${opts.bearer}` } : {},
  });
  const base = await createGraphqlContext({
    request,
  } as Parameters<typeof createGraphqlContext>[0]);
  return {
    ...base,
    observer: opts.observer,
    organizations: [],
    pgSettings: null,
  };
};

const run = async (
  source: string,
  variableValues: Record<string, unknown>,
  contextValue: Awaited<ReturnType<typeof contextFor>>,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const errors = validate(schema, document);
  if (errors.length > 0) return { errors };
  return (await execute({
    schema,
    document,
    variableValues,
    contextValue,
  })) as ExecutionResult;
};

const LIST = `query ($projectId: UUID!) {
  projectProductGrants(projectId: $projectId) { id product productName columnTitle }
}`;
const REVOKE = `mutation ($id: UUID!) {
  revokeProductProjectGrant(input: { id: $id }) { id revoked }
}`;

const grantExists = async (id: string) =>
  (
    await dbPool
      .select()
      .from(productProjectGrant)
      .where(eq(productProjectGrant.id, id))
  ).length > 0;

describe("connected products in project settings", () => {
  test("the grant table has no generated surface", () => {
    const fields = [
      ...Object.keys(schema.getQueryType()?.getFields() ?? {}),
      ...Object.keys(schema.getMutationType()?.getFields() ?? {}),
    ].filter((name) => /productprojectgrant/i.test(name));
    expect(fields.sort()).toEqual(["revokeProductProjectGrant"]);
  });

  test("an anonymous caller can neither list nor revoke", async () => {
    const anonymous = await contextFor({ observer: null });
    expect(
      (await run(LIST, { projectId: board.a!.projectId }, anonymous)).errors,
    ).toBeDefined();
    expect(
      (await run(REVOKE, { id: board.a!.grantId }, anonymous)).errors,
    ).toBeDefined();
    expect(await grantExists(board.a!.grantId)).toBe(true);
  });

  test("a workspace token cannot reach another workspace's grants", async () => {
    const token = await contextFor({ bearer: tokenA, observer: viewer });
    const listed = await run(LIST, { projectId: board.b!.projectId }, token);
    expect(listed.errors).toBeDefined();
    const revoked = await run(REVOKE, { id: board.b!.grantId }, token);
    expect(revoked.errors).toBeDefined();
    expect(await grantExists(board.b!.grantId)).toBe(true);
  });

  test("a project member lists, and an admin revokes", async () => {
    const session = await contextFor({ bearer: "session", observer: viewer });

    const listed = await run(LIST, { projectId: board.a!.projectId }, session);
    expect(listed.errors).toBeUndefined();
    expect(listed.data?.projectProductGrants).toEqual([
      {
        id: board.a!.grantId,
        product: "halcyon",
        productName: "Halcyon",
        columnTitle: "Inbox",
      },
    ]);

    const revoked = await run(REVOKE, { id: board.a!.grantId }, session);
    expect(revoked.data?.revokeProductProjectGrant).toEqual({
      id: board.a!.grantId,
      revoked: true,
    });
    expect(await grantExists(board.a!.grantId)).toBe(false);

    const gone = await run(REVOKE, { id: board.a!.grantId }, session);
    expect(gone.errors).toBeDefined();
  });
});
