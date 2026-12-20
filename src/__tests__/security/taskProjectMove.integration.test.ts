/**
 * Moving a task to another project does the same thing through updateTask as
 * through moveTask: a fresh number in the target project, and no labels of the
 * project it left. Run end to end through the executable schema against a real
 * Postgres (requires DATABASE_URL), with the caller a member of every project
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
const { columns, labels, projectColumns, projects, taskLabels, tasks, users } =
  await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const ORG = `project-move-${crypto.randomUUID()}`;

let author: typeof users.$inferSelect;
let sourceProjectId: string;
let sourceColumnId: string;
let targetProjectId: string;
let targetColumnId: string;
let projectLabelId: string;
let workspaceLabelId: string;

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
  const createProject = async (name: string) => {
    const [project] = await dbPool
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
      .values({ title: "Todo", projectId: project!.id, index: "a0" })
      .returning();
    return [project!.id, column!.id] as const;
  };
  [sourceProjectId, sourceColumnId] = await createProject("Source");
  [targetProjectId, targetColumnId] = await createProject("Target");

  const [projectLabel] = await dbPool
    .insert(labels)
    .values({ name: "Source only", color: "red", projectId: sourceProjectId })
    .returning();
  projectLabelId = projectLabel!.id;
  const [workspaceLabel] = await dbPool
    .insert(labels)
    .values({ name: `Shared ${ORG}`, color: "blue", organizationId: ORG })
    .returning();
  workspaceLabelId = workspaceLabel!.id;
});

afterAll(async () => {
  await dbPool.delete(labels).where(inArray(labels.id, [workspaceLabelId]));
  await dbPool.delete(projects).where(inArray(projects.organizationId, [ORG]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG]));
  await dbPool.delete(users).where(inArray(users.id, [author.id]));
});

/** A task in the given project, labelled with a project and a workspace label */
const createTask = async (projectId: string, columnId: string) => {
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Move me",
      description: "Move me",
      projectId,
      columnId,
      columnIndex: "a0",
      authorId: author.id,
    })
    .returning();
  if (projectId === sourceProjectId) {
    await dbPool.insert(taskLabels).values([
      { taskId: task!.id, labelId: projectLabelId },
      { taskId: task!.id, labelId: workspaceLabelId },
    ]);
  }
  return task!;
};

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

const paths = {
  updateTask: (taskId: string) =>
    run(UPDATE_TASK, {
      rowId: taskId,
      patch: { projectId: targetProjectId, columnId: targetColumnId },
    }),
  moveTask: (taskId: string) =>
    run(
      `mutation ($taskId: UUID!, $projectId: UUID!, $columnId: UUID!) {
        moveTask(input: { taskId: $taskId, projectId: $projectId, columnId: $columnId }) { taskId }
      }`,
      { taskId, projectId: targetProjectId, columnId: targetColumnId },
    ),
};

/** The target project's next task number */
const nextTargetNumber = async () => {
  const [project] = await dbPool
    .select({ nextTaskNumber: projects.nextTaskNumber })
    .from(projects)
    .where(inArray(projects.id, [targetProjectId]));
  return project!.nextTaskNumber;
};

/** The task's row and the ids of its labels, read from the database */
const stateOf = async (taskId: string) => {
  const task = await dbPool.query.tasks.findFirst({
    where: (table, { eq }) => eq(table.id, taskId),
  });
  const links = await dbPool.query.taskLabels.findMany({
    where: (table, { eq }) => eq(table.taskId, taskId),
  });
  return { task: task!, labelIds: links.map((link) => link.labelId).sort() };
};

describe("a task moved to another project", () => {
  for (const [path, move] of Object.entries(paths)) {
    test(`through ${path} takes a fresh number and drops the old project's labels`, async () => {
      // the target project already has a task, so keeping the old number
      // would collide with it
      await createTask(targetProjectId, targetColumnId);
      const task = await createTask(sourceProjectId, sourceColumnId);
      const expectedNumber = await nextTargetNumber();

      const result = await move(task.id);

      expect(result.errors).toBeUndefined();
      const { task: moved, labelIds } = await stateOf(task.id);
      expect(moved).toMatchObject({
        projectId: targetProjectId,
        columnId: targetColumnId,
        number: expectedNumber,
      });
      expect(labelIds).toEqual([workspaceLabelId]);
    });
  }

  test("through updateTask keeps the position the patch names", async () => {
    const task = await createTask(sourceProjectId, sourceColumnId);

    const result = await run(UPDATE_TASK, {
      rowId: task.id,
      patch: {
        projectId: targetProjectId,
        columnId: targetColumnId,
        columnIndex: "Zz",
      },
    });

    expect(result.errors).toBeUndefined();
    expect((await stateOf(task.id)).task).toMatchObject({
      projectId: targetProjectId,
      columnIndex: "Zz",
    });
  });

  const editsBesideMove = [
    ["a content edit", { content: "Edited" }],
    ["a cleared due date", { dueDate: null }],
    ["a cleared position", { columnIndex: null }],
  ] as const;

  for (const [name, edit] of editsBesideMove) {
    test(`through updateTask with ${name} changes nothing`, async () => {
      await createTask(targetProjectId, targetColumnId);
      const task = await createTask(sourceProjectId, sourceColumnId);
      const before = await stateOf(task.id);
      const numberBefore = await nextTargetNumber();

      const result = await run(UPDATE_TASK, {
        rowId: task.id,
        patch: {
          projectId: targetProjectId,
          columnId: targetColumnId,
          ...edit,
        },
      });

      expect(result.errors ?? []).not.toHaveLength(0);
      expect(await stateOf(task.id)).toEqual(before);
      expect(before.task).toMatchObject({
        projectId: sourceProjectId,
        columnId: sourceColumnId,
      });
      expect(before.labelIds).toEqual(
        [projectLabelId, workspaceLabelId].sort(),
      );
      expect(await nextTargetNumber()).toBe(numberBefore);
    });
  }
});
