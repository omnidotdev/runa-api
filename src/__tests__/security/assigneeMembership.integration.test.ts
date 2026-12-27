/**
 * An assignee must belong to the task's workspace, run end to end through the
 * executable schema against a real Postgres (requires DATABASE_URL). Warden is
 * stubbed to answer workspace membership; every other check passes, so a
 * refusal here comes from the assignee check alone
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { deletedIdentityHash } from "@omnidotdev/providers/deleted-identity";
import { eq, inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

/** Workspace members, by identity provider id, as Warden would answer */
const members = new Set<string>();

const actualAuthz = await import("lib/authz");

mock.module("lib/authz", () => ({
  ...actualAuthz,
  checkPermission: async (
    userId: string,
    resourceType: string,
    _resourceId: string,
    permission: string,
  ) =>
    resourceType === "organization" && permission === "member"
      ? members.has(userId)
      : true,
}));

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const {
  assignees,
  columns,
  deletedIdentityTable,
  projectColumns,
  projects,
  tasks,
  users,
} = await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const ORG = `assignee-${crypto.randomUUID()}`;

let caller: typeof users.$inferSelect;
let teammate: typeof users.$inferSelect;
let outsider: typeof users.$inferSelect;
let projectId: string;
let columnId: string;

const seedUser = async (name: string) => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name,
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  return user!;
};

beforeAll(async () => {
  caller = await seedUser("Caller");
  teammate = await seedUser("Teammate");
  outsider = await seedUser("Outsider");
  members.add(caller.identityProviderId);
  members.add(teammate.identityProviderId);

  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId: ORG, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Board",
      prefix: "BRD",
      slug: `board-${crypto.randomUUID()}`,
      organizationId: ORG,
      projectColumnId: projectColumn!.id,
      columnIndex: "a0",
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Todo", projectId: project!.id, index: "a0" })
    .returning();
  projectId = project!.id;
  columnId = column!.id;
});

/** A fresh task per case, so the per-task assignee limit never decides one */
const seedTask = async () => {
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Task",
      description: "",
      projectId,
      columnId,
      columnIndex: "a0",
      authorId: caller.id,
    })
    .returning();
  return task!.id;
};

afterAll(async () => {
  await dbPool.delete(projects).where(inArray(projects.organizationId, [ORG]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG]));
  await dbPool
    .delete(users)
    .where(inArray(users.id, [caller.id, teammate.id, outsider.id]));
});

const assign = async (
  taskId: string,
  userId: string,
): Promise<ExecutionResult> => {
  const document = parse(`mutation ($assignee: AssigneeInput!) {
    createAssignee(input: { assignee: $assignee }) { clientMutationId }
  }`);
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
    variableValues: { assignee: { taskId, userId } },
    contextValue: {
      ...base,
      observer: caller,
      organizations: [{ id: ORG }],
      pgSettings: null,
    },
  })) as ExecutionResult;
};

const assigneeIds = async (taskId: string) =>
  (
    await dbPool.query.assignees.findMany({
      where: (table, { eq }) => eq(table.taskId, taskId),
    })
  ).map((row) => row.userId);

describe("createAssignee", () => {
  test("refuses a user outside the task's workspace", async () => {
    const taskId = await seedTask();
    const result = await assign(taskId, outsider.identityProviderId);

    expect(result.errors ?? []).not.toHaveLength(0);
    expect(await assigneeIds(taskId)).not.toContain(outsider.id);
  });

  test("refuses an unknown identity and provisions no user for it", async () => {
    const stranger = crypto.randomUUID();
    const result = await assign(await seedTask(), stranger);

    expect(result.errors ?? []).not.toHaveLength(0);
    const provisioned = await dbPool.query.users.findFirst({
      where: (table, { eq }) => eq(table.identityProviderId, stranger),
    });
    expect(provisioned).toBeUndefined();
  });

  test("provisions a member who never signed in, unless deleted", async () => {
    const { deleteAccountUser } = await import("lib/idp/deleteAccountUser");
    const newcomer = crypto.randomUUID();
    const deleted = crypto.randomUUID();
    // Membership can outlive the account for a moment
    members.add(newcomer);
    members.add(deleted);
    await deleteAccountUser(dbPool, deleted);

    const assigned = await assign(await seedTask(), newcomer);
    const refusedTaskId = await seedTask();
    const refused = await assign(refusedTaskId, deleted);

    const rows = await dbPool
      .select({ identityProviderId: users.identityProviderId })
      .from(users)
      .where(inArray(users.identityProviderId, [newcomer, deleted]));
    await dbPool.delete(users).where(eq(users.identityProviderId, newcomer));
    await dbPool
      .delete(deletedIdentityTable)
      .where(
        eq(deletedIdentityTable.identityHash, deletedIdentityHash(deleted)),
      );

    expect(assigned.errors).toBeUndefined();
    expect(refused.errors?.[0]?.message).toBe("User not found");
    expect(await assigneeIds(refusedTaskId)).toHaveLength(0);
    expect(rows).toEqual([{ identityProviderId: newcomer }]);
  });

  test("assigns a member of the workspace", async () => {
    const taskId = await seedTask();
    const result = await assign(taskId, teammate.identityProviderId);

    expect(result.errors).toBeUndefined();
    expect(await assigneeIds(taskId)).toContain(teammate.id);
  });

  test("leaves no foreign assignee behind", async () => {
    const rows = await dbPool
      .select()
      .from(assignees)
      .where(inArray(assignees.userId, [outsider.id]));
    expect(rows).toHaveLength(0);
  });
});
