/**
 * Refused text must reach the client as a `CONTENT_REFUSED` error carrying the
 * fleet content-guidelines message, and must write nothing. Run end to end
 * through the executable schema the server ships, against a real Postgres
 * (requires DATABASE_URL). Moderation and Warden are stubbed: text containing
 * the flag token is blocked, and every caller holds every project permission
 */

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { eq, inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

const FLAGGED = "flag-this-text";

const actualAuthz = await import("lib/authz");
mock.module("lib/authz", () => ({
  ...actualAuthz,
  checkPermission: async () => true,
}));

const actualModeration = await import("lib/moderation");
mock.module("lib/moderation", () => ({
  ...actualModeration,
  moderateText: async (text: string) => ({
    flagged: text.includes(FLAGGED),
    score: 0,
    categories: [],
    matchedTerms: text.includes(FLAGGED) ? [FLAGGED] : [],
  }),
}));

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const { columns, posts, projectColumns, projects, tasks, users } = await import(
  "lib/db/schema"
);
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);
const { CONTENT_REFUSED_MESSAGE } = actualModeration;

const ORG = `moderation-refusal-${crypto.randomUUID()}`;

let author: typeof users.$inferSelect;
let taskId: string;

beforeAll(async () => {
  const [user] = await dbPool
    .insert(users)
    .values({
      identityProviderId: crypto.randomUUID(),
      name: "Author",
      email: `${crypto.randomUUID()}@example.com`,
    })
    .returning();
  author = user!;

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
  await dbPool.delete(users).where(eq(users.id, author.id));
});

/** Validate then execute as the author, as the server does */
const run = async (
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
      observer: author,
      organizations: [{ id: ORG }],
      pgSettings: null,
    },
  })) as ExecutionResult;
};

const UPDATE_POST = `mutation ($rowId: UUID!, $patch: PostPatch!) {
  updatePost(input: { rowId: $rowId, patch: $patch }) { clientMutationId }
}`;

const seedComment = async () => {
  const [post] = await dbPool
    .insert(posts)
    .values({ description: "Original", taskId, authorId: author.id })
    .returning();
  return post!.id;
};

const commentText = async (rowId: string) =>
  (
    await dbPool.query.posts.findFirst({
      where: (table, { eq }) => eq(table.id, rowId),
    })
  )?.description;

describe("moderation refusal", () => {
  test("refused text returns CONTENT_REFUSED with the fleet message", async () => {
    const rowId = await seedComment();

    const result = await run(UPDATE_POST, {
      rowId,
      patch: { description: `Edited ${FLAGGED}` },
    });

    expect(result.errors?.[0]?.message).toBe(CONTENT_REFUSED_MESSAGE);
    expect(result.errors?.[0]?.extensions?.code).toBe("CONTENT_REFUSED");
    expect(await commentText(rowId)).toBe("Original");
  });

  test("clean text is saved", async () => {
    const rowId = await seedComment();

    const result = await run(UPDATE_POST, {
      rowId,
      patch: { description: "Edited" },
    });

    expect(result.errors).toBeUndefined();
    expect(await commentText(rowId)).toBe("Edited");
  });
});
