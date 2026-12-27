/**
 * An attachment dropped into a comment must name a comment on the same task,
 * against a real Postgres (requires DATABASE_URL). Without the check, an editor
 * of one task could attach a file to a comment in another project or
 * workspace. Object storage, moderation, and plan limits are stubbed; the
 * database is real
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { eq, inArray } from "drizzle-orm";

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
const { attachments, columns, posts, projectColumns, projects, tasks } =
  await import("lib/db/schema");
const { default: attachmentUploadRoutes } = await import(
  "lib/media/upload.route"
);

const suffix = crypto.randomUUID();
const ORG_A = `attach-a-${suffix}`;
const ORG_B = `attach-b-${suffix}`;

/** A task and a comment on it, in its own workspace */
const seedTaskWithComment = async (organizationId: string) => {
  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId, index: "a0" })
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
    })
    .returning();
  const [post] = await dbPool
    .insert(posts)
    .values({ description: "Comment", taskId: task!.id })
    .returning();
  return { taskId: task!.id, postId: post!.id };
};

let own: { taskId: string; postId: string };
let foreign: { taskId: string; postId: string };

beforeAll(async () => {
  own = await seedTaskWithComment(ORG_A);
  foreign = await seedTaskWithComment(ORG_B);
});

afterAll(async () => {
  const orgs = [ORG_A, ORG_B];
  await dbPool
    .delete(attachments)
    .where(inArray(attachments.organizationId, orgs));
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
});

const upload = async (taskId: string, postId: string) => {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new TextEncoder().encode("notes")], { type: "text/plain" }),
    "notes.txt",
  );
  form.append("taskId", taskId);
  form.append("postId", postId);

  const res = await attachmentUploadRoutes.handle(
    new Request("http://test/api/attachments/upload", {
      method: "POST",
      body: form,
    }),
  );
  return res.status;
};

const attachmentsOn = (postId: string) =>
  dbPool.select().from(attachments).where(eq(attachments.postId, postId));

describe("attachment upload", () => {
  test("refuses a comment from another workspace", async () => {
    const status = await upload(own.taskId, foreign.postId);

    expect(status).toBe(404);
    expect(await attachmentsOn(foreign.postId)).toHaveLength(0);
  });

  test("accepts a comment on the same task", async () => {
    const status = await upload(own.taskId, own.postId);

    expect(status).toBeLessThan(300);
    expect(await attachmentsOn(own.postId)).toHaveLength(1);
  });
});
