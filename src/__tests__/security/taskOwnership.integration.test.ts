/**
 * Any member of a workspace may create a task, and a task (with the labels on
 * it) is edited, moved, or deleted only by its author or an admin or owner of
 * the workspace. Run end to end through the executable schema the server
 * ships, against a real Postgres (requires DATABASE_URL). Warden is stubbed to
 * answer by workspace role: an owner or admin holds every project permission,
 * a member holds member, and a user who has left the workspace holds none
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { and, eq, inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

type Role = "owner" | "admin" | "member";

/** Workspace roles, by identity provider id, as Warden would answer */
const roles = new Map<string, Role>();

const ROLE_RANK: Record<Role, number> = { member: 1, admin: 2, owner: 3 };

/** The lowest role that holds each permission (an editor is an admin in Runa) */
const PERMISSION_RANK: Record<string, number> = {
  viewer: 1,
  member: 1,
  editor: 2,
  admin: 2,
  owner: 3,
};

const actualAuthz = await import("lib/authz");

mock.module("lib/authz", () => ({
  ...actualAuthz,
  checkPermission: async (
    userId: string,
    _resourceType: string,
    _resourceId: string,
    permission: string,
  ) => {
    const role = roles.get(userId);
    if (!role) return false;
    return ROLE_RANK[role] >= (PERMISSION_RANK[permission] ?? 99);
  },
}));

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const { columns, labels, projectColumns, projects, taskLabels, tasks, users } =
  await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const ORG = `task-ownership-${crypto.randomUUID()}`;

type User = typeof users.$inferSelect;

/** Writes the tasks under test */
let author: User;
/** Another member of the same workspace */
let member: User;
let admin: User;
let owner: User;
/** A former member: wrote a task, then left the workspace */
let leaver: User;

let projectId: string;
let todoColumnId: string;
let doneColumnId: string;
/** A second project in the same workspace, with its own column */
let otherProjectId: string;
let otherColumnId: string;
let labelId: string;

const seedUser = async (name: string, role: Role | null) => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name,
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  if (role) roles.set(user!.identityProviderId, role);
  return user!;
};

const seedProject = async (projectColumnId: string) => {
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Board",
      prefix: "BRD",
      slug: `board-${crypto.randomUUID()}`,
      organizationId: ORG,
      projectColumnId,
      columnIndex: "a0",
    })
    .returning();
  return project!.id;
};

const seedColumn = async (forProjectId: string, title: string) => {
  const [column] = await dbPool
    .insert(columns)
    .values({ title, projectId: forProjectId, index: "a0" })
    .returning();
  return column!.id;
};

beforeAll(async () => {
  author = await seedUser("Author", "member");
  member = await seedUser("Member", "member");
  admin = await seedUser("Admin", "admin");
  owner = await seedUser("Owner", "owner");
  leaver = await seedUser("Leaver", null);

  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId: ORG, index: "a0" })
    .returning();
  projectId = await seedProject(projectColumn!.id);
  todoColumnId = await seedColumn(projectId, "Todo");
  doneColumnId = await seedColumn(projectId, "Done");
  otherProjectId = await seedProject(projectColumn!.id);
  otherColumnId = await seedColumn(otherProjectId, "Todo");

  const [label] = await dbPool
    .insert(labels)
    .values({ name: "Bug", color: "red", projectId })
    .returning();
  labelId = label!.id;
});

afterAll(async () => {
  await dbPool.delete(projects).where(inArray(projects.organizationId, [ORG]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG]));
  await dbPool
    .delete(users)
    .where(
      inArray(users.id, [author.id, member.id, admin.id, owner.id, leaver.id]),
    );
});

/** A fresh task per case, so a delete or move in one never decides another */
const seedTask = async (authorId: string) => {
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Original",
      description: "",
      projectId,
      columnId: todoColumnId,
      columnIndex: "a0",
      authorId,
    })
    .returning();
  return task!.id;
};

/** A fresh task with the label already on it */
const seedLabeledTask = async (authorId: string) => {
  const taskId = await seedTask(authorId);
  await dbPool.insert(taskLabels).values({ taskId, labelId });
  return taskId;
};

/** Validate then execute as `caller`, as the server does */
const runAs = async (
  caller: User,
  source: string,
  variableValues: Record<string, unknown>,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const validationErrors = validate(schema, document);
  if (validationErrors.length > 0) return { errors: validationErrors };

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
      observer: caller,
      organizations: [{ id: ORG }],
      pgSettings: null,
    },
  })) as ExecutionResult;
};

const CREATE_TASK = `mutation ($task: TaskInput!) {
  createTask(input: { task: $task }) { task { rowId authorId } }
}`;

const UPDATE_TASK = `mutation ($rowId: UUID!, $patch: TaskPatch!) {
  updateTask(input: { rowId: $rowId, patch: $patch }) { clientMutationId }
}`;

const DELETE_TASK = `mutation ($rowId: UUID!) {
  deleteTask(input: { rowId: $rowId }) { clientMutationId }
}`;

const MOVE_TASK = `mutation ($taskId: UUID!, $projectId: UUID!, $columnId: UUID!) {
  moveTask(input: { taskId: $taskId, projectId: $projectId, columnId: $columnId }) {
    taskId
  }
}`;

const CREATE_TASK_LABEL = `mutation ($taskLabel: TaskLabelInput!) {
  createTaskLabel(input: { taskLabel: $taskLabel }) { clientMutationId }
}`;

const DELETE_TASK_LABEL = `mutation ($taskId: UUID!, $labelId: UUID!) {
  deleteTaskLabel(input: { taskId: $taskId, labelId: $labelId }) {
    clientMutationId
  }
}`;

const createTask = (caller: User) =>
  runAs(caller, CREATE_TASK, {
    task: {
      content: "New",
      description: "",
      projectId,
      columnId: todoColumnId,
      columnIndex: "a0",
    },
  });

const editTask = (caller: User, rowId: string) =>
  runAs(caller, UPDATE_TASK, { rowId, patch: { content: "Edited" } });

const moveToColumn = (caller: User, rowId: string) =>
  runAs(caller, UPDATE_TASK, { rowId, patch: { columnId: doneColumnId } });

const patchToOtherProject = (caller: User, rowId: string) =>
  runAs(caller, UPDATE_TASK, {
    rowId,
    patch: { projectId: otherProjectId, columnId: otherColumnId },
  });

const moveToOtherProject = (caller: User, taskId: string) =>
  runAs(caller, MOVE_TASK, {
    taskId,
    projectId: otherProjectId,
    columnId: otherColumnId,
  });

const deleteTask = (caller: User, rowId: string) =>
  runAs(caller, DELETE_TASK, { rowId });

const addLabel = (caller: User, taskId: string) =>
  runAs(caller, CREATE_TASK_LABEL, { taskLabel: { taskId, labelId } });

const removeLabel = (caller: User, taskId: string) =>
  runAs(caller, DELETE_TASK_LABEL, { taskId, labelId });

const taskRow = (rowId: string) =>
  dbPool.query.tasks.findFirst({
    where: (table, { eq }) => eq(table.id, rowId),
  });

const hasLabel = async (taskId: string) =>
  (
    await dbPool
      .select()
      .from(taskLabels)
      .where(
        and(eq(taskLabels.taskId, taskId), eq(taskLabels.labelId, labelId)),
      )
  ).length > 0;

/** A refused operation surfaces at least one error */
const expectRefused = (result: ExecutionResult) => {
  expect(result.errors ?? []).not.toHaveLength(0);
};

describe("any member of the workspace can create a task", () => {
  test("a member creates a task and is stamped as its author", async () => {
    const result = await createTask(member);

    expect(result.errors).toBeUndefined();
    const created = (
      result.data as { createTask: { task: { authorId: string } } }
    ).createTask.task;
    expect(created.authorId).toBe(member.id);
  });

  test("a user who has left the workspace cannot create a task", async () => {
    expectRefused(await createTask(leaver));
  });
});

describe("a task is edited, moved, or deleted only by its author or an admin", () => {
  test("the author can edit their own task", async () => {
    const rowId = await seedTask(author.id);

    expect((await editTask(author, rowId)).errors).toBeUndefined();
    expect((await taskRow(rowId))?.content).toBe("Edited");
  });

  test("the author can move their own task to another column", async () => {
    const rowId = await seedTask(author.id);

    expect((await moveToColumn(author, rowId)).errors).toBeUndefined();
    expect((await taskRow(rowId))?.columnId).toBe(doneColumnId);
  });

  test("the author can delete their own task", async () => {
    const rowId = await seedTask(author.id);

    expect((await deleteTask(author, rowId)).errors).toBeUndefined();
    expect(await taskRow(rowId)).toBeUndefined();
  });

  test("another member cannot edit, move, or delete the task", async () => {
    const rowId = await seedTask(author.id);

    expectRefused(await editTask(member, rowId));
    expectRefused(await moveToColumn(member, rowId));
    expectRefused(await deleteTask(member, rowId));

    const row = await taskRow(rowId);
    expect(row?.content).toBe("Original");
    expect(row?.columnId).toBe(todoColumnId);
  });

  test("a workspace admin can edit, move, and delete another member's task", async () => {
    const rowId = await seedTask(author.id);

    expect((await editTask(admin, rowId)).errors).toBeUndefined();
    expect((await moveToColumn(admin, rowId)).errors).toBeUndefined();
    const row = await taskRow(rowId);
    expect(row?.content).toBe("Edited");
    expect(row?.columnId).toBe(doneColumnId);

    expect((await deleteTask(admin, rowId)).errors).toBeUndefined();
    expect(await taskRow(rowId)).toBeUndefined();
  });

  test("a workspace owner can delete another member's task", async () => {
    const rowId = await seedTask(author.id);

    expect((await deleteTask(owner, rowId)).errors).toBeUndefined();
    expect(await taskRow(rowId)).toBeUndefined();
  });

  test("an author who has left the workspace cannot edit or delete the task", async () => {
    const rowId = await seedTask(leaver.id);

    expectRefused(await editTask(leaver, rowId));
    expectRefused(await deleteTask(leaver, rowId));
    expect((await taskRow(rowId))?.content).toBe("Original");
  });
});

describe("a task moves to another project only by its author or an admin", () => {
  test("the author can move their own task with moveTask", async () => {
    const rowId = await seedTask(author.id);

    expect((await moveToOtherProject(author, rowId)).errors).toBeUndefined();
    expect((await taskRow(rowId))?.projectId).toBe(otherProjectId);
  });

  test("the author can move their own task with an updateTask patch", async () => {
    const rowId = await seedTask(author.id);

    expect((await patchToOtherProject(author, rowId)).errors).toBeUndefined();
    expect((await taskRow(rowId))?.projectId).toBe(otherProjectId);
  });

  test("another member cannot move the task to another project", async () => {
    const rowId = await seedTask(author.id);

    expectRefused(await moveToOtherProject(member, rowId));
    expectRefused(await patchToOtherProject(member, rowId));
    expect((await taskRow(rowId))?.projectId).toBe(projectId);
  });

  test("a workspace admin can move another member's task to another project", async () => {
    const rowId = await seedTask(author.id);

    expect((await moveToOtherProject(admin, rowId)).errors).toBeUndefined();
    expect((await taskRow(rowId))?.projectId).toBe(otherProjectId);
  });
});

describe("labels on a task are changed only by its author or an admin", () => {
  test("the author can add and remove a label on their own task", async () => {
    const taskId = await seedTask(author.id);

    expect((await addLabel(author, taskId)).errors).toBeUndefined();
    expect(await hasLabel(taskId)).toBe(true);
    expect((await removeLabel(author, taskId)).errors).toBeUndefined();
    expect(await hasLabel(taskId)).toBe(false);
  });

  test("another member cannot add a label to the task", async () => {
    const taskId = await seedTask(author.id);

    expectRefused(await addLabel(member, taskId));
    expect(await hasLabel(taskId)).toBe(false);
  });

  test("another member cannot remove a label from the task", async () => {
    const taskId = await seedLabeledTask(author.id);

    expectRefused(await removeLabel(member, taskId));
    expect(await hasLabel(taskId)).toBe(true);
  });

  test("a workspace admin can add and remove a label on another member's task", async () => {
    const taskId = await seedTask(author.id);

    expect((await addLabel(admin, taskId)).errors).toBeUndefined();
    expect(await hasLabel(taskId)).toBe(true);
    expect((await removeLabel(admin, taskId)).errors).toBeUndefined();
    expect(await hasLabel(taskId)).toBe(false);
  });
});
