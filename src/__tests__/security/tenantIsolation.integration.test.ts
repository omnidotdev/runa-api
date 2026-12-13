/**
 * Tenant isolation, run end to end through the executable schema the server
 * ships, against a real Postgres (requires DATABASE_URL). Authorization is not
 * configured here (AUTHZ_API_URL unset, so every permission check passes
 * outside production), which models a caller who is an admin of every project
 * it names: each case below must still be refused by the schema or by the
 * plugins themselves, never by Warden
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { inArray } from "drizzle-orm";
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
  emojis,
  labels,
  posts,
  projectColumns,
  projectLinks,
  projects,
  settings,
  tasks,
  users,
} = await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);
const { createApiToken } = await import("lib/tokens/apiTokens");

const suffix = crypto.randomUUID();
const ORG_A = `tenant-a-${suffix}`;
const ORG_B = `tenant-b-${suffix}`;

/** One workspace's fixture rows */
interface Tenant {
  projectColumnId: string;
  projectId: string;
  columnId: string;
  taskId: string;
  postId: string;
  emojiId: string;
  labelId: string;
  orgLabelId: string;
  linkId: string;
  settingsId: string;
}

let viewer: typeof users.$inferSelect;
let tenantA: Tenant;
let tenantB: Tenant;
let tokenA: string;

const seedTenant = async (organizationId: string): Promise<Tenant> => {
  // names and urls differ per workspace, so a move that is not refused would
  // succeed rather than trip a unique constraint
  const tag = organizationId.slice(0, 8);
  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: `Planned ${tag}`, organizationId, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Board",
      prefix: "BRD",
      slug: `board-${crypto.randomUUID()}`,
      organizationId,
      projectColumnId: projectColumn!.id,
      columnIndex: "a0",
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Todo", projectId: project!.id, index: "a0" })
    .returning();
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Task",
      description: "",
      projectId: project!.id,
      columnId: column!.id,
      columnIndex: "a0",
      authorId: viewer.id,
    })
    .returning();
  const [post] = await dbPool
    .insert(posts)
    .values({ description: "Comment", taskId: task!.id, authorId: viewer.id })
    .returning();
  const [emoji] = await dbPool
    .insert(emojis)
    .values({ emoji: "+1", postId: post!.id, userId: viewer.id })
    .returning();
  const [label] = await dbPool
    .insert(labels)
    .values({ name: `Bug ${tag}`, color: "red", projectId: project!.id })
    .returning();
  const [orgLabel] = await dbPool
    .insert(labels)
    .values({ name: `Shared ${tag}`, color: "blue", organizationId })
    .returning();
  const [link] = await dbPool
    .insert(projectLinks)
    .values({ projectId: project!.id, url: `https://example.com/${tag}` })
    .returning();
  const [setting] = await dbPool
    .insert(settings)
    .values({ organizationId })
    .returning();

  return {
    projectColumnId: projectColumn!.id,
    projectId: project!.id,
    columnId: column!.id,
    taskId: task!.id,
    postId: post!.id,
    emojiId: emoji!.id,
    labelId: label!.id,
    orgLabelId: orgLabel!.id,
    linkId: link!.id,
    settingsId: setting!.id,
  };
};

beforeAll(async () => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name: "Admin of both",
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  viewer = user!;
  tenantA = await seedTenant(ORG_A);
  tenantB = await seedTenant(ORG_B);
  ({ secret: tokenA } = await createApiToken({
    organizationId: ORG_A,
    name: "Integration",
    scopes: ["project:read", "project:write", "task:write"],
    createdBy: viewer.identityProviderId,
  }));
});

afterAll(async () => {
  const orgs = [ORG_A, ORG_B];
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool.delete(labels).where(inArray(labels.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
  await dbPool.delete(settings).where(inArray(settings.organizationId, orgs));
  await dbPool.delete(apiToken).where(inArray(apiToken.organizationId, orgs));
  await dbPool.delete(users).where(inArray(users.id, [viewer.id]));
});

/** Build a request context the way the server does, then attach the caller */
const contextFor = async (opts: {
  bearer?: string;
  observer: typeof users.$inferSelect | null;
  organizations?: { id: string }[];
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
    organizations: opts.organizations ?? [],
    pgSettings: null,
  };
};

const sessionContext = () =>
  contextFor({
    bearer: "session-token",
    observer: viewer,
    organizations: [{ id: ORG_A }, { id: ORG_B }],
  });

/** Validate then execute, as the server does */
const run = async (
  source: string,
  variableValues: Record<string, unknown>,
  contextValue: Awaited<ReturnType<typeof contextFor>>,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const validationErrors = validate(schema, document);
  if (validationErrors.length > 0) return { errors: validationErrors };
  return (await execute({
    schema,
    document,
    variableValues,
    contextValue,
  })) as ExecutionResult;
};

/** A refused operation surfaces at least one error */
const expectRefused = (result: ExecutionResult) => {
  expect(result.errors ?? []).not.toHaveLength(0);
};

const findRow = <T extends { id: unknown }>(
  rows: T[],
  id: string,
): T | undefined => rows.find((row) => row.id === id);

describe("a project cannot move to another workspace", () => {
  test("updateProject refuses an organizationId patch", async () => {
    const result = await run(
      `mutation ($id: UUID!, $org: String!) {
        updateProject(input: { rowId: $id, patch: { organizationId: $org } }) {
          project { rowId }
        }
      }`,
      { id: tenantA.projectId, org: ORG_B },
      await sessionContext(),
    );

    expectRefused(result);
    const project = await dbPool.query.projects.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.projectId),
    });
    expect(project?.organizationId).toBe(ORG_A);
  });

  test("updateProject refuses a status column from another workspace", async () => {
    const result = await run(
      `mutation ($id: UUID!, $projectColumnId: UUID!) {
        updateProject(input: { rowId: $id, patch: { projectColumnId: $projectColumnId } }) {
          project { rowId }
        }
      }`,
      { id: tenantA.projectId, projectColumnId: tenantB.projectColumnId },
      await sessionContext(),
    );

    expectRefused(result);
    const project = await dbPool.query.projects.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.projectId),
    });
    expect(project?.projectColumnId).toBe(tenantA.projectColumnId);
  });
});

describe("child rows cannot be reparented into another tenant", () => {
  const cases: {
    name: string;
    mutation: string;
    field: string;
    type: "UUID" | "String";
    id: (a: Tenant) => string;
    value: (b: Tenant) => string;
  }[] = [
    {
      name: "a column to another project",
      mutation: "updateColumn",
      field: "projectId",
      type: "UUID",
      id: (a) => a.columnId,
      value: (b) => b.projectId,
    },
    {
      name: "a project link to another project",
      mutation: "updateProjectLink",
      field: "projectId",
      type: "UUID",
      id: (a) => a.linkId,
      value: (b) => b.projectId,
    },
    {
      name: "a comment to another task",
      mutation: "updatePost",
      field: "taskId",
      type: "UUID",
      id: (a) => a.postId,
      value: (b) => b.taskId,
    },
    {
      name: "a reaction to another comment",
      mutation: "updateEmoji",
      field: "postId",
      type: "UUID",
      id: (a) => a.emojiId,
      value: (b) => b.postId,
    },
    {
      name: "a project label to another project",
      mutation: "updateLabel",
      field: "projectId",
      type: "UUID",
      id: (a) => a.labelId,
      value: (b) => b.projectId,
    },
    {
      name: "a workspace label to another workspace",
      mutation: "updateLabel",
      field: "organizationId",
      type: "String",
      id: (a) => a.orgLabelId,
      value: () => ORG_B,
    },
    {
      name: "a status column to another workspace",
      mutation: "updateProjectColumn",
      field: "organizationId",
      type: "String",
      id: (a) => a.projectColumnId,
      value: () => ORG_B,
    },
  ];

  for (const { name, mutation, field, type, id, value } of cases) {
    test(`${mutation} refuses moving ${name}`, async () => {
      const result = await run(
        `mutation ($id: UUID!, $value: ${type}!) {
          ${mutation}(input: { rowId: $id, patch: { ${field}: $value } }) {
            clientMutationId
          }
        }`,
        { id: id(tenantA), value: value(tenantB) },
        await sessionContext(),
      );

      expectRefused(result);
    });
  }

  test("the rows still belong to their original parents", async () => {
    const [column, link, post, emoji, label, orgLabel, projectColumn] =
      await Promise.all([
        dbPool.select().from(columns),
        dbPool.select().from(projectLinks),
        dbPool.select().from(posts),
        dbPool.select().from(emojis),
        dbPool.select().from(labels),
        dbPool.select().from(labels),
        dbPool.select().from(projectColumns),
      ]);
    expect(findRow(column, tenantA.columnId)?.projectId).toBe(
      tenantA.projectId,
    );
    expect(findRow(link, tenantA.linkId)?.projectId).toBe(tenantA.projectId);
    expect(findRow(post, tenantA.postId)?.taskId).toBe(tenantA.taskId);
    expect(findRow(emoji, tenantA.emojiId)?.postId).toBe(tenantA.postId);
    expect(findRow(label, tenantA.labelId)?.projectId).toBe(tenantA.projectId);
    expect(findRow(orgLabel, tenantA.orgLabelId)?.organizationId).toBe(ORG_A);
    expect(
      findRow(projectColumn, tenantA.projectColumnId)?.organizationId,
    ).toBe(ORG_A);
  });

  test("updateTask refuses a column from another project", async () => {
    const result = await run(
      `mutation ($id: UUID!, $columnId: UUID!) {
        updateTask(input: { rowId: $id, patch: { columnId: $columnId } }) {
          task { rowId }
        }
      }`,
      { id: tenantA.taskId, columnId: tenantB.columnId },
      await sessionContext(),
    );

    expectRefused(result);
    const task = await dbPool.query.tasks.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.taskId),
    });
    expect(task?.columnId).toBe(tenantA.columnId);
  });
});

describe("node id mutations and unchecked mutations are not reachable", () => {
  test("an anonymous caller cannot update a project by its node id", async () => {
    const nodeId = btoa(JSON.stringify(["Project", tenantA.projectId]));
    const result = await run(
      `mutation ($id: ID!) {
        updateProjectById(input: { id: $id, patch: { name: "Renamed" } }) {
          clientMutationId
        }
      }`,
      { id: nodeId },
      await contextFor({ observer: null }),
    );

    expectRefused(result);
    const project = await dbPool.query.projects.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.projectId),
    });
    expect(project?.name).toBe("Board");
  });

  test("an anonymous caller cannot change a workspace's settings", async () => {
    const result = await run(
      `mutation ($id: UUID!) {
        updateSetting(input: { rowId: $id, patch: { viewMode: "list" } }) {
          clientMutationId
        }
      }`,
      { id: tenantA.settingsId },
      await contextFor({ observer: null }),
    );

    expectRefused(result);
    const setting = await dbPool.query.settings.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.settingsId),
    });
    expect(setting?.viewMode).toBe("board");
  });
});

describe("an API token is bound to its workspace", () => {
  const tokenContext = () => contextFor({ bearer: tokenA, observer: viewer });

  test("it can write in its own workspace", async () => {
    const result = await run(
      `mutation ($id: UUID!) {
        updateProject(input: { rowId: $id, patch: { description: "via token" } }) {
          project { rowId }
        }
      }`,
      { id: tenantA.projectId },
      await tokenContext(),
    );

    expect(result.errors).toBeUndefined();
  });

  test("it cannot write in another workspace its creator belongs to", async () => {
    const result = await run(
      `mutation ($id: UUID!) {
        updateProject(input: { rowId: $id, patch: { description: "via token" } }) {
          project { rowId }
        }
      }`,
      { id: tenantB.projectId },
      await tokenContext(),
    );

    expectRefused(result);
    const project = await dbPool.query.projects.findFirst({
      where: (table, { eq }) => eq(table.id, tenantB.projectId),
    });
    expect(project?.description).not.toBe("via token");
  });

  test("it cannot create a task in another workspace", async () => {
    const result = await run(
      `mutation ($projectId: UUID!, $columnId: UUID!, $authorId: UUID!) {
        createTask(input: { task: {
          content: "Planted", description: "", projectId: $projectId,
          columnId: $columnId, columnIndex: "a1", authorId: $authorId
        } }) {
          task { rowId }
        }
      }`,
      {
        projectId: tenantB.projectId,
        columnId: tenantB.columnId,
        authorId: viewer.id,
      },
      await tokenContext(),
    );

    expectRefused(result);
  });

  test("it reads nothing once its creator no longer resolves", async () => {
    // a project of its own, so no other case can have moved it away first
    const [project] = await dbPool
      .insert(projects)
      .values({
        name: "Private",
        prefix: "PRV",
        slug: `private-${crypto.randomUUID()}`,
        organizationId: ORG_A,
        projectColumnId: tenantA.projectColumnId,
        columnIndex: "a1",
      })
      .returning();

    const result = await run(
      "query { projects { nodes { rowId } } }",
      {},
      await contextFor({ bearer: tokenA, observer: null }),
    );

    expect(result.errors).toBeUndefined();
    const rowIds = (
      result.data as { projects: { nodes: { rowId: string }[] } }
    ).projects.nodes.map((node) => node.rowId);
    expect(rowIds).not.toContain(project!.id);
  });
});
