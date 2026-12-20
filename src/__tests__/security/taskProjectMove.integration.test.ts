/**
 * A task changes project only through moveTask, keeps the number its project
 * gave it, and is never moved out of a project the caller was not checked
 * against. Run end to end through the executable schema against a real
 * Postgres (requires DATABASE_URL), with moveTask wrapped so a second request's
 * move can land before or after it
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

const members = new Set<string>();
const forbiddenProjects = new Set<string>();
// A second request's work, run while this request's permission check is out
let duringCheck: (() => Promise<void>) | null = null;
const actualAuthz = await import("lib/authz");
mock.module("lib/authz", () => ({
  ...actualAuthz,
  checkPermission: async (userId: string, _type: string, id: string) => {
    const hook = duringCheck;
    duringCheck = null;
    if (hook) await hook();
    return members.has(userId) && !forbiddenProjects.has(id);
  },
}));

// A second request's move, run just before or just after the helper
const actualMove = await import("lib/tasks/moveTask");
const realMoveTask = actualMove.moveTask;
let beforeMove: (() => Promise<void>) | null = null;
let afterMove: (() => Promise<void>) | null = null;
mock.module("lib/tasks/moveTask", () => ({
  moveTask: async (...args: Parameters<typeof realMoveTask>) => {
    const before = beforeMove;
    beforeMove = null;
    if (before) await before();
    const result = await realMoveTask(...args);
    const after = afterMove;
    afterMove = null;
    if (after) await after();
    return result;
  },
}));

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool, pgPool } = await import("lib/db/db");
const { columns, projectColumns, projects, tasks, users } = await import(
  "lib/db/schema"
);
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const ORG = `project-move-${crypto.randomUUID()}`;
let author: typeof users.$inferSelect;
const project: Record<string, { id: string; column: string }> = {};

beforeAll(async () => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name: "Project move author",
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  author = user!;
  members.add(author.identityProviderId);

  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId: ORG, index: "a0" })
    .returning();
  for (const name of ["source", "target", "third", "locked"]) {
    const [row] = await dbPool
      .insert(projects)
      .values({
        name,
        prefix: "MOV",
        slug: `project-move-${crypto.randomUUID()}`,
        organizationId: ORG,
        projectColumnId: projectColumn!.id,
        columnIndex: "a0",
      })
      .returning();
    const [column] = await dbPool
      .insert(columns)
      .values({ title: "Todo", projectId: row!.id, index: "a0" })
      .returning();
    project[name] = { id: row!.id, column: column!.id };
  }
});

afterAll(async () => {
  await dbPool.delete(projects).where(inArray(projects.organizationId, [ORG]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG]));
  await dbPool.delete(users).where(inArray(users.id, [author.id]));
});

const insertTask = async (name: string) => {
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Task",
      description: "Task",
      projectId: project[name]!.id,
      columnId: project[name]!.column,
      columnIndex: "a0",
      authorId: author.id,
    })
    .returning();
  return task!;
};

const taskRow = async (taskId: string) =>
  (await dbPool.query.tasks.findFirst({
    where: (table, { eq }) => eq(table.id, taskId),
  }))!;

/** Validate then execute, as the server does */
const run = async (
  source: string,
  variableValues: Record<string, unknown>,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const errors = validate(schema, document);
  if (errors.length > 0) return { errors };
  const request = new Request("http://localhost/graphql", {
    headers: { authorization: "Bearer session-token" },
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
      observer: author,
      organizations: [{ id: ORG }],
      pgSettings: null,
    },
  })) as ExecutionResult;
};

const UPDATE_TASK = `mutation ($rowId: UUID!, $patch: TaskPatch!) {
  updateTask(input: { rowId: $rowId, patch: $patch }) { task { rowId } }
}`;

const MOVE_TASK = `mutation ($taskId: UUID!, $projectId: UUID!, $columnId: UUID!) {
  moveTask(input: { taskId: $taskId, projectId: $projectId, columnId: $columnId }) { taskId }
}`;

describe("updateTask never moves a task to another project", () => {
  test("a project change is refused, even with a move racing it", async () => {
    // the third project already has task 1, so a move into it hands out 2
    await insertTask("third");
    const task = await insertTask("source");
    afterMove = async () => {
      await realMoveTask(pgPool, {
        taskId: task.id,
        expectedSourceProjectId: project.target!.id,
        targetProjectId: project.third!.id,
        targetColumnId: project.third!.column,
      });
    };

    const result = await run(UPDATE_TASK, {
      rowId: task.id,
      patch: {
        projectId: project.target!.id,
        columnId: project.target!.column,
      },
    });
    afterMove = null;

    expect(result.errors?.[0]?.message).toContain("projectId");
    expect(await taskRow(task.id)).toMatchObject({
      projectId: project.source!.id,
      number: task.number,
    });
    // the target project can still create tasks
    await insertTask("target");
    await insertTask("target");
  });
});

const CREATE_TASK = `mutation ($task: TaskInput!) {
  createTask(input: { task: $task }) { task { rowId } }
}`;

describe("a task's number is never chosen by the caller", () => {
  test("createTask refuses a number", async () => {
    await insertTask("source");
    const [row] = await dbPool
      .select({ next: projects.nextTaskNumber })
      .from(projects)
      .where(inArray(projects.id, [project.source!.id]));

    const result = await run(CREATE_TASK, {
      task: {
        content: "Task",
        description: "Task",
        projectId: project.source!.id,
        columnId: project.source!.column,
        columnIndex: "b0",
        number: row!.next,
      },
    });

    expect(result.errors?.[0]?.message).toContain("number");
    // the project can still create tasks
    await insertTask("source");
    await insertTask("source");
  });

  test("an author cannot take the number the project hands out next", async () => {
    const task = await insertTask("source");
    const [row] = await dbPool
      .select({ next: projects.nextTaskNumber })
      .from(projects)
      .where(inArray(projects.id, [project.source!.id]));

    const result = await run(UPDATE_TASK, {
      rowId: task.id,
      patch: { number: row!.next },
    });

    expect(result.errors?.[0]?.message).toContain("number");
    expect((await taskRow(task.id)).number).toBe(task.number);
    // the project can still create tasks
    await insertTask("source");
  });
});

describe("updateTask with a move racing it", () => {
  test("a column change is refused once the task has left the checked project", async () => {
    const task = await insertTask("source");
    duringCheck = async () => {
      await realMoveTask(pgPool, {
        taskId: task.id,
        expectedSourceProjectId: project.source!.id,
        targetProjectId: project.target!.id,
        targetColumnId: project.target!.column,
      });
    };

    const result = await run(UPDATE_TASK, {
      rowId: task.id,
      patch: { columnId: project.source!.column },
    });
    duringCheck = null;

    expect(result.errors?.[0]?.message).toContain("moved by someone else");
    expect(await taskRow(task.id)).toMatchObject({
      projectId: project.target!.id,
      columnId: project.target!.column,
    });
  });

  test("a column change applies when nothing raced it", async () => {
    const task = await insertTask("source");
    const [second] = await dbPool
      .insert(columns)
      .values({ title: "Done", projectId: project.source!.id, index: "a1" })
      .returning();

    const result = await run(UPDATE_TASK, {
      rowId: task.id,
      patch: { columnId: second!.id },
    });

    expect(result.errors).toBeUndefined();
    expect((await taskRow(task.id)).columnId).toBe(second!.id);
  });
});

describe("moveTask with a move racing it", () => {
  test("never pulls a task out of a project the caller cannot write", async () => {
    const task = await insertTask("source");
    forbiddenProjects.add(project.locked!.id);
    // after the permission checks, another request moves the task into a
    // project this caller may not write
    beforeMove = async () => {
      await realMoveTask(pgPool, {
        taskId: task.id,
        expectedSourceProjectId: project.source!.id,
        targetProjectId: project.locked!.id,
        targetColumnId: project.locked!.column,
      });
    };

    const result = await run(MOVE_TASK, {
      taskId: task.id,
      projectId: project.target!.id,
      columnId: project.target!.column,
    });
    beforeMove = null;
    forbiddenProjects.clear();

    expect(result.errors ?? []).not.toHaveLength(0);
    expect((await taskRow(task.id)).projectId).toBe(project.locked!.id);
  });

  test("moves the task when nothing raced it", async () => {
    const task = await insertTask("source");

    const result = await run(MOVE_TASK, {
      taskId: task.id,
      projectId: project.target!.id,
      columnId: project.target!.column,
    });

    expect(result.errors).toBeUndefined();
    expect((await taskRow(task.id)).projectId).toBe(project.target!.id);
  });
});
