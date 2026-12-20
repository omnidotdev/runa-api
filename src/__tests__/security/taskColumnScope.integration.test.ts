/**
 * A task's column always belongs to the task's project, whichever mutation
 * moves it, and nothing reads a column through a task. Run end to end through
 * the executable schema against a real Postgres (requires DATABASE_URL), with
 * the caller a member of every project
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

const members = new Set<string>();
const actualAuthz = await import("lib/authz");
mock.module("lib/authz", () => ({
  ...actualAuthz,
  checkPermission: async (userId: string) => members.has(userId),
}));

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const { columns, projectColumns, projects, tasks, users } = await import(
  "lib/db/schema"
);
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const ORG = `column-scope-${crypto.randomUUID()}`;
const SECRET = `Secret ${crypto.randomUUID()}`;

let author: typeof users.$inferSelect;
let privateProjectId: string;
let privateColumnId: string;
let publicProjectId: string;
let publicColumnId: string;

beforeAll(async () => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name: "Column scope author",
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  author = user!;
  members.add(author.identityProviderId);

  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId: ORG, index: "a0" })
    .returning();
  const createProject = async (isPublic: boolean) => {
    const [project] = await dbPool
      .insert(projects)
      .values({
        name: isPublic ? "Public" : "Private",
        prefix: "COL",
        slug: `column-scope-${crypto.randomUUID()}`,
        organizationId: ORG,
        projectColumnId: projectColumn!.id,
        columnIndex: "a0",
        isPublic,
      })
      .returning();
    return project!.id;
  };
  privateProjectId = await createProject(false);
  publicProjectId = await createProject(true);

  const [privateColumn] = await dbPool
    .insert(columns)
    .values({ title: SECRET, projectId: privateProjectId, index: "a0" })
    .returning();
  privateColumnId = privateColumn!.id;
  const [publicColumn] = await dbPool
    .insert(columns)
    .values({ title: "Todo", projectId: publicProjectId, index: "a0" })
    .returning();
  publicColumnId = publicColumn!.id;
});

/** A fresh task in the private project's column */
const createPrivateTask = async () => {
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: SECRET,
      description: SECRET,
      projectId: privateProjectId,
      columnId: privateColumnId,
      columnIndex: "a0",
      authorId: author.id,
    })
    .returning();
  return task!.id;
};

afterAll(async () => {
  await dbPool.delete(projects).where(inArray(projects.organizationId, [ORG]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG]));
  await dbPool.delete(users).where(inArray(users.id, [author.id]));
});

/** Validate then execute, as the server does */
const run = async (
  source: string,
  variableValues: Record<string, unknown>,
  observer: typeof users.$inferSelect | null,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const errors = validate(schema, document);
  if (errors.length > 0) return { errors };
  const request = new Request("http://localhost/graphql", {
    headers: observer ? { authorization: "Bearer session-token" } : {},
  });
  const base = await createGraphqlContext({
    request,
  } as Parameters<typeof createGraphqlContext>[0]);
  return (await execute({
    schema,
    document,
    variableValues,
    contextValue: {
      ...base,
      observer,
      organizations: observer ? [{ id: ORG }] : [],
      pgSettings: null,
    },
  })) as ExecutionResult;
};

const UPDATE_TASK = `mutation ($rowId: UUID!, $patch: TaskPatch!) {
  updateTask(input: { rowId: $rowId, patch: $patch }) { task { rowId } }
}`;

const MOVE_TASK = `mutation ($taskId: UUID!, $projectId: UUID!, $columnId: UUID!) {
  moveTask(input: { taskId: $taskId, projectId: $projectId, columnId: $columnId }) { projectId columnId }
}`;

/** The task's project and its column's project, read from the database */
const placement = async (taskId: string) => {
  const task = await dbPool.query.tasks.findFirst({
    where: (table, { eq }) => eq(table.id, taskId),
  });
  const column = await dbPool.query.columns.findFirst({
    where: (table, { eq }) => eq(table.id, task!.columnId),
  });
  return { projectId: task!.projectId, columnProjectId: column!.projectId };
};

describe("aggregates stay scoped for an anonymous caller", () => {
  test("distinct counts and grouped aggregates never see a private task", async () => {
    await createPrivateTask();

    const result = await run(
      `query {
        tasks {
          totalCount
          aggregates { distinctCount { content rowId } }
          groupedAggregates(groupBy: [CONTENT]) { keys distinctCount { rowId } }
        }
        users { aggregates { distinctCount { rowId } } groupedAggregates(groupBy: [NAME]) { keys } }
      }`,
      {},
      null,
    );

    expect(result.errors).toBeUndefined();
    expect(JSON.stringify(result.data)).not.toContain(SECRET);
    expect(JSON.stringify(result.data)).not.toContain("Column scope author");
  });
});

describe("a task's column stays inside the task's project", () => {
  test("updateTask refuses a project change that names no column", async () => {
    const taskId = await createPrivateTask();

    const result = await run(
      UPDATE_TASK,
      { rowId: taskId, patch: { projectId: publicProjectId } },
      author,
    );

    expect(result.errors ?? []).not.toHaveLength(0);
    expect(await placement(taskId)).toEqual({
      projectId: privateProjectId,
      columnProjectId: privateProjectId,
    });
  });

  test("updateTask refuses a project change into a column of another project", async () => {
    const taskId = await createPrivateTask();

    const result = await run(
      UPDATE_TASK,
      {
        rowId: taskId,
        patch: { projectId: publicProjectId, columnId: privateColumnId },
      },
      author,
    );

    expect(result.errors ?? []).not.toHaveLength(0);
    expect((await placement(taskId)).projectId).toBe(privateProjectId);
  });

  test("updateTask moves a task with a column of the target project", async () => {
    const taskId = await createPrivateTask();

    const result = await run(
      UPDATE_TASK,
      {
        rowId: taskId,
        patch: { projectId: publicProjectId, columnId: publicColumnId },
      },
      author,
    );

    expect(result.errors).toBeUndefined();
    expect(await placement(taskId)).toEqual({
      projectId: publicProjectId,
      columnProjectId: publicProjectId,
    });
  });

  test("moveTask refuses a column of another project", async () => {
    const taskId = await createPrivateTask();

    const result = await run(
      MOVE_TASK,
      { taskId, projectId: publicProjectId, columnId: privateColumnId },
      author,
    );

    expect(result.errors ?? []).not.toHaveLength(0);
    expect((await placement(taskId)).projectId).toBe(privateProjectId);
  });

  test("moveTask moves a task with a column of the target project", async () => {
    const taskId = await createPrivateTask();

    const result = await run(
      MOVE_TASK,
      { taskId, projectId: publicProjectId, columnId: publicColumnId },
      author,
    );

    expect(result.errors).toBeUndefined();
    expect(await placement(taskId)).toEqual({
      projectId: publicProjectId,
      columnProjectId: publicProjectId,
    });
  });

  test("an anonymous caller cannot filter tasks through their column", async () => {
    // a task left in another project's column (as rows written before these
    // checks may be) must not expose that column's title
    const taskId = await createPrivateTask();
    await dbPool
      .update(tasks)
      .set({ projectId: publicProjectId })
      .where(inArray(tasks.id, [taskId]));

    const result = await run(
      `query ($projectId: UUID!, $prefix: String!) {
        tasks(filter: { projectId: { equalTo: $projectId }, column: { title: { startsWith: $prefix } } }) {
          totalCount
        }
      }`,
      { projectId: publicProjectId, prefix: "Secret" },
      null,
    );

    expect(result.errors ?? []).not.toHaveLength(0);
    expect(result.data ?? null).toBeNull();
  });
});
