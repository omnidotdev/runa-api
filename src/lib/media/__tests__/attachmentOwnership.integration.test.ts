/**
 * Attaching a file edits the task (or the comment it was dropped into), so a
 * member attaches only to a task or comment they wrote, and removes only a file
 * they uploaded or one on a task they wrote; an admin or owner of the workspace
 * may do either anywhere. Against a real Postgres (requires DATABASE_URL).
 * Warden is stubbed to answer by workspace role, the bearer token is taken as
 * the caller's identity provider id, and object storage, moderation, and plan
 * limits are stubbed
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { eq, inArray } from "drizzle-orm";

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

const actualUtil = await import("lib/media/util");

mock.module("lib/media/util", () => ({
  ...actualUtil,
  resolveSubject: async (authorization: string | null) => {
    const token = authorization?.startsWith("Bearer ")
      ? authorization.slice(7)
      : null;
    return { sub: token, token };
  },
}));

const realProviders = await import("lib/providers");

mock.module("lib/providers", () => ({
  ...realProviders,
  storage: {
    upload: async ({ key }: { key: string }) => ({ key }),
    delete: async () => undefined,
  },
}));

// keep the real refusal helper: the upload routes import it alongside the
// stubbed check
const actualImageModeration = await import("lib/moderation/image");
mock.module("lib/moderation/image", () => ({
  ...actualImageModeration,
  moderateImage: async () => ({ verdict: "allow" }),
}));

mock.module("lib/entitlements", () => ({
  isWithinLimit: async () => true,
}));

const { dbPool } = await import("lib/db/db");
const { attachments, columns, posts, projectColumns, projects, tasks, users } =
  await import("lib/db/schema");
const { default: attachmentUploadRoutes } = await import(
  "lib/media/upload.route"
);
const { default: attachmentDeleteRoutes } = await import(
  "lib/media/delete.route"
);

const ORG = `attach-owner-${crypto.randomUUID()}`;

type User = typeof users.$inferSelect;

/** Writes the task under test */
let author: User;
/** Another member of the same workspace */
let member: User;
let admin: User;

let taskId: string;
/** A comment by `member` on the author's task */
let memberPostId: string;

const seedUser = async (name: string, role: Role) => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name,
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  roles.set(user!.identityProviderId, role);
  return user!;
};

beforeAll(async () => {
  author = await seedUser("Author", "member");
  member = await seedUser("Member", "member");
  admin = await seedUser("Admin", "admin");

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
  const [post] = await dbPool
    .insert(posts)
    .values({ description: "Comment", taskId, authorId: member.id })
    .returning();
  memberPostId = post!.id;
});

afterAll(async () => {
  await dbPool
    .delete(attachments)
    .where(inArray(attachments.organizationId, [ORG]));
  await dbPool.delete(projects).where(inArray(projects.organizationId, [ORG]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG]));
  await dbPool
    .delete(users)
    .where(inArray(users.id, [author.id, member.id, admin.id]));
});

const upload = async (caller: User, postId?: string) => {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new TextEncoder().encode("notes")], { type: "text/plain" }),
    "notes.txt",
  );
  form.append("taskId", taskId);
  if (postId) form.append("postId", postId);

  const res = await attachmentUploadRoutes.handle(
    new Request("http://test/api/attachments/upload", {
      method: "POST",
      headers: { authorization: `Bearer ${caller.identityProviderId}` },
      body: form,
    }),
  );
  return res.status;
};

const remove = async (caller: User, id: string) => {
  const res = await attachmentDeleteRoutes.handle(
    new Request(`http://test/api/attachments/${id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${caller.identityProviderId}` },
    }),
  );
  return res.status;
};

/** A fresh attachment per case, uploaded by `uploader` */
const seedAttachment = async (uploader: User, postId?: string) => {
  const key = `runa/${ORG}/${taskId}/${crypto.randomUUID()}.txt`;
  const [attachment] = await dbPool
    .insert(attachments)
    .values({
      taskId,
      postId: postId ?? null,
      authorId: uploader.id,
      organizationId: ORG,
      filename: "notes.txt",
      mimeType: "text/plain",
      fileSize: 5,
      kind: "file",
      storageKey: key,
      url: key,
    })
    .returning();
  return attachment!.id;
};

const attachmentExists = async (id: string) =>
  (await dbPool.select().from(attachments).where(eq(attachments.id, id)))
    .length > 0;

describe("attaching a file", () => {
  test("the task's author can attach a file to their task", async () => {
    expect(await upload(author)).toBe(201);
  });

  test("another member cannot attach a file to the task", async () => {
    expect(await upload(member)).toBe(403);
  });

  test("a member can attach a file to their own comment on the task", async () => {
    expect(await upload(member, memberPostId)).toBe(201);
  });

  test("a workspace admin can attach a file to another member's task", async () => {
    expect(await upload(admin)).toBe(201);
  });
});

describe("removing a file", () => {
  test("the uploader can remove their file", async () => {
    const id = await seedAttachment(member, memberPostId);

    expect(await remove(member, id)).toBe(200);
    expect(await attachmentExists(id)).toBe(false);
  });

  test("the task's author can remove a file on their task", async () => {
    const id = await seedAttachment(admin);

    expect(await remove(author, id)).toBe(200);
    expect(await attachmentExists(id)).toBe(false);
  });

  test("another member cannot remove a file on the task", async () => {
    const id = await seedAttachment(author);

    expect(await remove(member, id)).toBe(403);
    expect(await attachmentExists(id)).toBe(true);
  });

  test("a workspace admin can remove another member's file", async () => {
    const id = await seedAttachment(author);

    expect(await remove(admin, id)).toBe(200);
    expect(await attachmentExists(id)).toBe(false);
  });
});
