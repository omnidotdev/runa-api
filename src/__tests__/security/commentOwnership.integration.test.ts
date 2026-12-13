/**
 * Only a comment's author, or an admin or owner of the workspace, may edit or
 * delete it, and the same holds for a reaction. Run end to end through the
 * executable schema the server ships, against a real Postgres (requires
 * DATABASE_URL). Warden is stubbed to answer by workspace role: an owner or
 * admin holds every project permission, a member holds member, and a user who
 * has left the workspace holds none
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { inArray } from "drizzle-orm";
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
const { columns, emojis, posts, projectColumns, projects, tasks, users } =
  await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const ORG = `comment-ownership-${crypto.randomUUID()}`;

type User = typeof users.$inferSelect;

/** Writes the comments and reactions under test */
let author: User;
/** Another member of the same workspace */
let member: User;
let admin: User;
let owner: User;
/** A former member: wrote a comment, then left the workspace */
let leaver: User;
let taskId: string;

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
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Task",
      description: "",
      projectId: project!.id,
      columnId: column!.id,
      columnIndex: "a0",
      authorId: author.id,
    })
    .returning();
  taskId = task!.id;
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

/** A fresh comment per case, so a delete in one never decides another */
const seedComment = async (authorId: string) => {
  const [post] = await dbPool
    .insert(posts)
    .values({ description: "Original", taskId, authorId })
    .returning();
  return post!.id;
};

/** A fresh reaction per case, on a fresh comment */
const seedReaction = async (userId: string) => {
  const postId = await seedComment(author.id);
  const [emoji] = await dbPool
    .insert(emojis)
    .values({ emoji: "original", postId, userId })
    .returning();
  return emoji!.id;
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

const UPDATE_POST = `mutation ($rowId: UUID!, $patch: PostPatch!) {
  updatePost(input: { rowId: $rowId, patch: $patch }) { clientMutationId }
}`;

const DELETE_POST = `mutation ($rowId: UUID!) {
  deletePost(input: { rowId: $rowId }) { clientMutationId }
}`;

const UPDATE_EMOJI = `mutation ($rowId: UUID!, $patch: EmojiPatch!) {
  updateEmoji(input: { rowId: $rowId, patch: $patch }) { clientMutationId }
}`;

const DELETE_EMOJI = `mutation ($rowId: UUID!) {
  deleteEmoji(input: { rowId: $rowId }) { clientMutationId }
}`;

const editComment = (caller: User, rowId: string) =>
  runAs(caller, UPDATE_POST, { rowId, patch: { description: "Edited" } });

const deleteComment = (caller: User, rowId: string) =>
  runAs(caller, DELETE_POST, { rowId });

const editReaction = (caller: User, rowId: string) =>
  runAs(caller, UPDATE_EMOJI, { rowId, patch: { emoji: "edited" } });

const deleteReaction = (caller: User, rowId: string) =>
  runAs(caller, DELETE_EMOJI, { rowId });

const commentText = async (rowId: string) =>
  (
    await dbPool.query.posts.findFirst({
      where: (table, { eq }) => eq(table.id, rowId),
    })
  )?.description;

const reactionText = async (rowId: string) =>
  (
    await dbPool.query.emojis.findFirst({
      where: (table, { eq }) => eq(table.id, rowId),
    })
  )?.emoji;

/** A refused operation surfaces at least one error */
const expectRefused = (result: ExecutionResult) => {
  expect(result.errors ?? []).not.toHaveLength(0);
};

describe("a comment is edited or deleted only by its author or an admin", () => {
  test("another member cannot edit the comment", async () => {
    const rowId = await seedComment(author.id);

    expectRefused(await editComment(member, rowId));
    expect(await commentText(rowId)).toBe("Original");
  });

  test("another member cannot delete the comment", async () => {
    const rowId = await seedComment(author.id);

    expectRefused(await deleteComment(member, rowId));
    expect(await commentText(rowId)).toBe("Original");
  });

  test("the author can edit the comment", async () => {
    const rowId = await seedComment(author.id);

    expect((await editComment(author, rowId)).errors).toBeUndefined();
    expect(await commentText(rowId)).toBe("Edited");
  });

  test("the author can delete the comment", async () => {
    const rowId = await seedComment(author.id);

    expect((await deleteComment(author, rowId)).errors).toBeUndefined();
    expect(await commentText(rowId)).toBeUndefined();
  });

  test("a workspace admin can edit and delete another member's comment", async () => {
    const rowId = await seedComment(author.id);

    expect((await editComment(admin, rowId)).errors).toBeUndefined();
    expect(await commentText(rowId)).toBe("Edited");
    expect((await deleteComment(admin, rowId)).errors).toBeUndefined();
    expect(await commentText(rowId)).toBeUndefined();
  });

  test("a workspace owner can delete another member's comment", async () => {
    const rowId = await seedComment(author.id);

    expect((await deleteComment(owner, rowId)).errors).toBeUndefined();
    expect(await commentText(rowId)).toBeUndefined();
  });

  test("an author who has left the workspace cannot edit or delete the comment", async () => {
    const rowId = await seedComment(leaver.id);

    expectRefused(await editComment(leaver, rowId));
    expectRefused(await deleteComment(leaver, rowId));
    expect(await commentText(rowId)).toBe("Original");
  });
});

describe("a reaction is changed or removed only by its owner or an admin", () => {
  test("another member cannot change the reaction", async () => {
    const rowId = await seedReaction(author.id);

    expectRefused(await editReaction(member, rowId));
    expect(await reactionText(rowId)).toBe("original");
  });

  test("another member cannot remove the reaction", async () => {
    const rowId = await seedReaction(author.id);

    expectRefused(await deleteReaction(member, rowId));
    expect(await reactionText(rowId)).toBe("original");
  });

  test("the owner of the reaction can change and remove it", async () => {
    const rowId = await seedReaction(author.id);

    expect((await editReaction(author, rowId)).errors).toBeUndefined();
    expect(await reactionText(rowId)).toBe("edited");
    expect((await deleteReaction(author, rowId)).errors).toBeUndefined();
    expect(await reactionText(rowId)).toBeUndefined();
  });

  test("a workspace admin can change and remove another member's reaction", async () => {
    const rowId = await seedReaction(author.id);

    expect((await editReaction(admin, rowId)).errors).toBeUndefined();
    expect(await reactionText(rowId)).toBe("edited");
    expect((await deleteReaction(admin, rowId)).errors).toBeUndefined();
    expect(await reactionText(rowId)).toBeUndefined();
  });
});
