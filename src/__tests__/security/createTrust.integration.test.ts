/**
 * Create-side trust, run end to end through the executable schema the server
 * ships, against a real Postgres (requires DATABASE_URL). Authorization is not
 * configured here (AUTHZ_API_URL unset, so every permission check passes
 * outside production), which models a caller who may write everywhere it
 * names. Each case must still be refused by the plugins themselves: a create
 * may only stamp the caller as author, and every reference on the new row must
 * stay inside the tenant the row is created in
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const {
  columns,
  labels,
  posts,
  projectColumns,
  projects,
  tasks,
  userPreferences,
  users,
} = await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const suffix = crypto.randomUUID();
const ORG_A = `trust-a-${suffix}`;
const ORG_B = `trust-b-${suffix}`;

/** One workspace's fixture rows */
interface Tenant {
  projectColumnId: string;
  projectId: string;
  columnId: string;
  /** A second project in the same workspace, with its own column */
  siblingProjectId: string;
  siblingColumnId: string;
  taskId: string;
  postId: string;
  labelId: string;
  orgLabelId: string;
}

let caller: typeof users.$inferSelect;
let victim: typeof users.$inferSelect;
let tenantA: Tenant;
let tenantB: Tenant;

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

const seedProject = async (organizationId: string, projectColumnId: string) => {
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Board",
      prefix: "BRD",
      slug: `board-${crypto.randomUUID()}`,
      organizationId,
      projectColumnId,
      columnIndex: "a0",
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Todo", projectId: project!.id, index: "a0" })
    .returning();
  return { projectId: project!.id, columnId: column!.id };
};

const seedTenant = async (organizationId: string): Promise<Tenant> => {
  const tag = organizationId.slice(0, 8);
  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({ title: `Planned ${tag}`, organizationId, index: "a0" })
    .returning();
  const main = await seedProject(organizationId, projectColumn!.id);
  const sibling = await seedProject(organizationId, projectColumn!.id);
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "Task",
      description: "",
      projectId: main.projectId,
      columnId: main.columnId,
      columnIndex: "a0",
      authorId: victim.id,
    })
    .returning();
  const [post] = await dbPool
    .insert(posts)
    .values({ description: "Comment", taskId: task!.id, authorId: victim.id })
    .returning();
  const [label] = await dbPool
    .insert(labels)
    .values({ name: `Bug ${tag}`, color: "red", projectId: main.projectId })
    .returning();
  const [orgLabel] = await dbPool
    .insert(labels)
    .values({ name: `Shared ${tag}`, color: "blue", organizationId })
    .returning();

  return {
    projectColumnId: projectColumn!.id,
    projectId: main.projectId,
    columnId: main.columnId,
    siblingProjectId: sibling.projectId,
    siblingColumnId: sibling.columnId,
    taskId: task!.id,
    postId: post!.id,
    labelId: label!.id,
    orgLabelId: orgLabel!.id,
  };
};

beforeAll(async () => {
  caller = await seedUser("Caller");
  victim = await seedUser("Victim");
  tenantA = await seedTenant(ORG_A);
  tenantB = await seedTenant(ORG_B);
});

afterAll(async () => {
  const orgs = [ORG_A, ORG_B];
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool.delete(labels).where(inArray(labels.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
  await dbPool.delete(users).where(inArray(users.id, [caller.id, victim.id]));
});

/** The caller, signed in as a member of workspace A only */
const callerContext = async () => {
  const request = new Request("http://localhost/graphql", {
    headers: { authorization: "Bearer session-token" },
  });
  const base = await createGraphqlContext({
    request,
  } as Parameters<typeof createGraphqlContext>[0]);
  return {
    ...base,
    observer: caller,
    organizations: [{ id: ORG_A }] as never[],
    pgSettings: null,
  };
};

/** Validate then execute, as the server does */
const run = async (
  source: string,
  variableValues: Record<string, unknown>,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const validationErrors = validate(schema, document);
  if (validationErrors.length > 0) return { errors: validationErrors };
  return (await execute({
    schema,
    document,
    variableValues,
    contextValue: await callerContext(),
  })) as ExecutionResult;
};

/** A refused operation surfaces at least one error */
const expectRefused = (result: ExecutionResult) => {
  expect(result.errors ?? []).not.toHaveLength(0);
};

const CREATE_TASK = `mutation ($task: TaskInput!) {
  createTask(input: { task: $task }) {
    task { rowId authorId }
  }
}`;

const tasksByContent = (content: string) =>
  dbPool.query.tasks.findMany({
    where: (table, { eq }) => eq(table.content, content),
  });

describe("a task is created in a column of its own project", () => {
  test("createTask refuses a column from another project in the same workspace", async () => {
    const result = await run(CREATE_TASK, {
      task: {
        content: "Sibling column",
        description: "",
        projectId: tenantA.projectId,
        columnId: tenantA.siblingColumnId,
        columnIndex: "a1",
      },
    });

    expectRefused(result);
    expect(await tasksByContent("Sibling column")).toHaveLength(0);
  });

  test("createTask refuses a column from another workspace", async () => {
    const result = await run(CREATE_TASK, {
      task: {
        content: "Foreign column",
        description: "",
        projectId: tenantA.projectId,
        columnId: tenantB.columnId,
        columnIndex: "a1",
      },
    });

    expectRefused(result);
    expect(await tasksByContent("Foreign column")).toHaveLength(0);
  });

  test("createTask accepts a column of the task's project", async () => {
    const result = await run(CREATE_TASK, {
      task: {
        content: "Own column",
        description: "",
        projectId: tenantA.projectId,
        columnId: tenantA.columnId,
        columnIndex: "a1",
        authorId: caller.id,
      },
    });

    expect(result.errors).toBeUndefined();
    const [task] = await tasksByContent("Own column");
    expect(task?.columnId).toBe(tenantA.columnId);
    expect(task?.authorId).toBe(caller.id);
  });
});

describe("a create can only name the caller as author", () => {
  test("createTask refuses another user as author", async () => {
    const result = await run(CREATE_TASK, {
      task: {
        content: "Forged author",
        description: "",
        projectId: tenantA.projectId,
        columnId: tenantA.columnId,
        columnIndex: "a2",
        authorId: victim.id,
      },
    });

    expectRefused(result);
    expect(await tasksByContent("Forged author")).toHaveLength(0);
  });

  test("createTask stamps the caller when no author is given", async () => {
    const result = await run(CREATE_TASK, {
      task: {
        content: "No author",
        description: "",
        projectId: tenantA.projectId,
        columnId: tenantA.columnId,
        columnIndex: "a3",
      },
    });

    expect(result.errors).toBeUndefined();
    const [task] = await tasksByContent("No author");
    expect(task?.authorId).toBe(caller.id);
  });

  test("createPost refuses another user as author", async () => {
    const result = await run(
      `mutation ($post: PostInput!) {
        createPost(input: { post: $post }) { post { rowId } }
      }`,
      {
        post: {
          taskId: tenantA.taskId,
          description: "Forged comment",
          authorId: victim.id,
        },
      },
    );

    expectRefused(result);
    const rows = await dbPool.query.posts.findMany({
      where: (table, { eq }) => eq(table.description, "Forged comment"),
    });
    expect(rows).toHaveLength(0);
  });

  test("createPost stamps the caller when no author is given", async () => {
    const result = await run(
      `mutation ($post: PostInput!) {
        createPost(input: { post: $post }) { post { rowId } }
      }`,
      { post: { taskId: tenantA.taskId, description: "Unsigned comment" } },
    );

    expect(result.errors).toBeUndefined();
    const [post] = await dbPool.query.posts.findMany({
      where: (table, { eq }) => eq(table.description, "Unsigned comment"),
    });
    expect(post?.authorId).toBe(caller.id);
  });

  test("createEmoji refuses another user's reaction", async () => {
    const result = await run(
      `mutation ($emoji: EmojiInput!) {
        createEmoji(input: { emoji: $emoji }) { emoji { rowId } }
      }`,
      { emoji: { postId: tenantA.postId, userId: victim.id, emoji: "forged" } },
    );

    expectRefused(result);
    const rows = await dbPool.query.emojis.findMany({
      where: (table, { eq }) => eq(table.emoji, "forged"),
    });
    expect(rows).toHaveLength(0);
  });

  test("createEmoji accepts the caller's own reaction", async () => {
    const result = await run(
      `mutation ($emoji: EmojiInput!) {
        createEmoji(input: { emoji: $emoji }) { emoji { rowId } }
      }`,
      { emoji: { postId: tenantA.postId, userId: caller.id, emoji: "own" } },
    );

    expect(result.errors).toBeUndefined();
  });
});

describe("references on a new row stay inside its tenant", () => {
  test("createProject refuses a status column from another workspace", async () => {
    const slug = `planted-${crypto.randomUUID()}`;
    const result = await run(
      `mutation ($project: ProjectInput!) {
        createProject(input: { project: $project }) { project { rowId } }
      }`,
      {
        project: {
          name: "Planted",
          slug,
          organizationId: ORG_A,
          projectColumnId: tenantB.projectColumnId,
          columnIndex: "a9",
        },
      },
    );

    expectRefused(result);
    const rows = await dbPool.query.projects.findMany({
      where: (table, { eq }) => eq(table.slug, slug),
    });
    expect(rows).toHaveLength(0);
  });

  test("createTaskLabel refuses another workspace's project label", async () => {
    const result = await run(
      `mutation ($taskLabel: TaskLabelInput!) {
        createTaskLabel(input: { taskLabel: $taskLabel }) { clientMutationId }
      }`,
      { taskLabel: { taskId: tenantA.taskId, labelId: tenantB.labelId } },
    );

    expectRefused(result);
  });

  test("createTaskLabel refuses another workspace's shared label", async () => {
    const result = await run(
      `mutation ($taskLabel: TaskLabelInput!) {
        createTaskLabel(input: { taskLabel: $taskLabel }) { clientMutationId }
      }`,
      { taskLabel: { taskId: tenantA.taskId, labelId: tenantB.orgLabelId } },
    );

    expectRefused(result);
  });

  test("createTaskLabel refuses a label of another project in the same workspace", async () => {
    const [siblingLabel] = await dbPool
      .insert(labels)
      .values({
        name: "Sibling",
        color: "green",
        projectId: tenantA.siblingProjectId,
      })
      .returning();

    const result = await run(
      `mutation ($taskLabel: TaskLabelInput!) {
        createTaskLabel(input: { taskLabel: $taskLabel }) { clientMutationId }
      }`,
      { taskLabel: { taskId: tenantA.taskId, labelId: siblingLabel!.id } },
    );

    expectRefused(result);
  });

  test("no foreign label was attached to the task", async () => {
    const rows = await dbPool.query.taskLabels.findMany({
      where: (table, { eq }) => eq(table.taskId, tenantA.taskId),
    });
    expect(rows).toHaveLength(0);
  });

  test("createTaskLabel accepts the task's project label and its workspace label", async () => {
    for (const labelId of [tenantA.labelId, tenantA.orgLabelId]) {
      const result = await run(
        `mutation ($taskLabel: TaskLabelInput!) {
          createTaskLabel(input: { taskLabel: $taskLabel }) { clientMutationId }
        }`,
        { taskLabel: { taskId: tenantA.taskId, labelId } },
      );

      expect(result.errors).toBeUndefined();
    }
  });

  test("createUserPreference refuses a private project of another workspace", async () => {
    const result = await run(
      `mutation ($pref: UserPreferenceInput!) {
        createUserPreference(input: { userPreference: $pref }) {
          userPreference { rowId }
        }
      }`,
      { pref: { userId: caller.id, projectId: tenantB.projectId } },
    );

    expectRefused(result);
    const rows = await dbPool
      .select()
      .from(userPreferences)
      .where(inArray(userPreferences.projectId, [tenantB.projectId]));
    expect(rows.filter((row) => row.userId === caller.id)).toHaveLength(0);
  });

  test("createUserPreference accepts a project of the caller's workspace", async () => {
    const result = await run(
      `mutation ($pref: UserPreferenceInput!) {
        createUserPreference(input: { userPreference: $pref }) {
          userPreference { rowId }
        }
      }`,
      { pref: { userId: caller.id, projectId: tenantA.siblingProjectId } },
    );

    expect(result.errors).toBeUndefined();
  });
});

describe("authors and owners are not patchable", () => {
  test("updateTask refuses an authorId patch", async () => {
    const result = await run(
      `mutation ($id: UUID!, $authorId: UUID!) {
        updateTask(input: { rowId: $id, patch: { authorId: $authorId } }) {
          task { rowId }
        }
      }`,
      { id: tenantA.taskId, authorId: caller.id },
    );

    expectRefused(result);
    const task = await dbPool.query.tasks.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.taskId),
    });
    expect(task?.authorId).toBe(victim.id);
  });

  test("updatePost refuses an authorId patch", async () => {
    const result = await run(
      `mutation ($id: UUID!, $authorId: UUID!) {
        updatePost(input: { rowId: $id, patch: { authorId: $authorId } }) {
          post { rowId }
        }
      }`,
      { id: tenantA.postId, authorId: caller.id },
    );

    expectRefused(result);
    const post = await dbPool.query.posts.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.postId),
    });
    expect(post?.authorId).toBe(victim.id);
  });

  test("updateTask refuses a rowId patch", async () => {
    const result = await run(
      `mutation ($id: UUID!, $newId: UUID!) {
        updateTask(input: { rowId: $id, patch: { rowId: $newId } }) {
          task { rowId }
        }
      }`,
      { id: tenantA.taskId, newId: crypto.randomUUID() },
    );

    expectRefused(result);
    const task = await dbPool.query.tasks.findFirst({
      where: (table, { eq }) => eq(table.id, tenantA.taskId),
    });
    expect(task).toBeDefined();
  });
});
