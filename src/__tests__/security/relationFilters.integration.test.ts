/**
 * Read scoping across relations, run end to end through the executable schema
 * the server ships, against a real Postgres (requires DATABASE_URL). One user
 * writes in a private project of one workspace and in a public project of
 * another, so the user is visible to anyone through the public board. Neither
 * an anonymous caller nor a member of the public workspace may learn anything
 * about the private project through that user, by filter, ordering, or nested
 * read. The relation filters the app relies on keep working
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { inArray } from "drizzle-orm";
import { execute } from "grafast";
import { parse, validate } from "graphql";

import type { ExecutionResult } from "graphql";

const { schema } = await import("generated/graphql/schema.executable");
const { dbPool } = await import("lib/db/db");
const {
  assignees,
  attachments,
  columns,
  labels,
  posts,
  projectColumns,
  projects,
  taskLabels,
  tasks,
  users,
} = await import("lib/db/schema");
const { default: createGraphqlContext } = await import(
  "lib/graphql/createGraphqlContext"
);

const suffix = crypto.randomUUID();
const PRIVATE_ORG = `private-${suffix}`;
const PUBLIC_ORG = `public-${suffix}`;
const SECRET = `Secret ${suffix}`;

let author: typeof users.$inferSelect;
let outsider: typeof users.$inferSelect;
let publicProjectId: string;
let publicTaskId: string;
let otherPublicTaskId: string;
let publicLabelId: string;
let privateTaskId: string;

const seedProject = async (opts: {
  organizationId: string;
  isPublic: boolean;
  content: string;
}) => {
  const [projectColumn] = await dbPool
    .insert(projectColumns)
    .values({
      title: `Planned ${crypto.randomUUID()}`,
      organizationId: opts.organizationId,
      index: "a0",
    })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: opts.isPublic ? "Public board" : `${SECRET} board`,
      prefix: "BRD",
      slug: `board-${crypto.randomUUID()}`,
      organizationId: opts.organizationId,
      projectColumnId: projectColumn!.id,
      columnIndex: "a0",
      isPublic: opts.isPublic,
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Done", projectId: project!.id, index: "a0" })
    .returning();
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: opts.content,
      description: opts.content,
      projectId: project!.id,
      columnId: column!.id,
      columnIndex: "a0",
      authorId: author.id,
      dueDate: new Date().toISOString(),
    })
    .returning();
  const [post] = await dbPool
    .insert(posts)
    .values({
      description: opts.content,
      taskId: task!.id,
      authorId: author.id,
    })
    .returning();
  await dbPool.insert(attachments).values({
    taskId: task!.id,
    postId: post!.id,
    authorId: author.id,
    organizationId: opts.organizationId,
    filename: `${opts.content}.pdf`,
    mimeType: "application/pdf",
    fileSize: 1,
    kind: "file",
    storageKey: `test/${crypto.randomUUID()}`,
    url: `https://example.com/${crypto.randomUUID()}`,
  });
  await dbPool
    .insert(assignees)
    .values({ taskId: task!.id, userId: author.id });

  return { projectId: project!.id, columnId: column!.id, taskId: task!.id };
};

beforeAll(async () => {
  const inserted = await dbPool
    .insert(users)
    .values([
      {
        identityProviderId: crypto.randomUUID(),
        name: "Author in both",
        email: `${crypto.randomUUID()}@example.com`,
      },
      {
        identityProviderId: crypto.randomUUID(),
        name: "Member of the public workspace only",
        email: `${crypto.randomUUID()}@example.com`,
      },
    ])
    .returning();
  author = inserted[0]!;
  outsider = inserted[1]!;

  const secret = await seedProject({
    organizationId: PRIVATE_ORG,
    isPublic: false,
    content: SECRET,
  });
  privateTaskId = secret.taskId;

  const open = await seedProject({
    organizationId: PUBLIC_ORG,
    isPublic: true,
    content: "Public task",
  });
  publicProjectId = open.projectId;
  publicTaskId = open.taskId;

  // a second public task with no assignee and no label, so the app's
  // assignee and label filters have something to leave out
  const [other] = await dbPool
    .insert(tasks)
    .values({
      content: "Unassigned public task",
      description: "",
      projectId: open.projectId,
      columnId: open.columnId,
      columnIndex: "a1",
      authorId: outsider.id,
    })
    .returning();
  otherPublicTaskId = other!.id;

  const [label] = await dbPool
    .insert(labels)
    .values({ name: "Bug", color: "red", projectId: open.projectId })
    .returning();
  publicLabelId = label!.id;
  await dbPool
    .insert(taskLabels)
    .values({ taskId: publicTaskId, labelId: publicLabelId });
});

afterAll(async () => {
  const orgs = [PRIVATE_ORG, PUBLIC_ORG];
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
  await dbPool.delete(users).where(inArray(users.id, [author.id, outsider.id]));
});

/** Build a request context the way the server does, then attach the caller */
const contextFor = async (opts: {
  observer: typeof users.$inferSelect | null;
  organizations?: { id: string }[];
}) => {
  const request = new Request("http://localhost/graphql", {
    headers: opts.observer ? { authorization: "Bearer session-token" } : {},
  });
  const base = await createGraphqlContext({
    request,
  } as Parameters<typeof createGraphqlContext>[0]);
  return {
    ...base,
    observer: opts.observer,
    organizations: opts.organizations ?? [],
    pgSettings: null,
  };
};

const anonymous = () => contextFor({ observer: null });

const publicMember = () =>
  contextFor({ observer: outsider, organizations: [{ id: PUBLIC_ORG }] });

/** Validate then execute, as the server does */
const run = async (
  source: string,
  variableValues: Record<string, unknown>,
  contextValue: Awaited<ReturnType<typeof contextFor>>,
): Promise<ExecutionResult> => {
  const document = parse(source);
  const validationErrors = validate(schema, document);
  if (validationErrors.length > 0) return { errors: validationErrors };
  return (await execute({
    schema,
    document,
    variableValues,
    contextValue,
  })) as ExecutionResult;
};

const callers = [
  ["an anonymous caller", anonymous],
  ["a member of another workspace", publicMember],
] as const;

describe("a visible row cannot be filtered on hidden related rows", () => {
  const probes: [name: string, query: string][] = [
    [
      "a user by the content of tasks they wrote",
      `query ($secret: String!) {
        users(filter: { authoredTasks: { some: { content: { startsWith: $secret } } } }) {
          nodes { rowId }
        }
      }`,
    ],
    [
      "a user by the text of comments they wrote",
      `query ($secret: String!) {
        users(filter: { authoredPosts: { some: { description: { startsWith: $secret } } } }) {
          nodes { rowId }
        }
      }`,
    ],
    [
      "a user by the names of files they attached",
      `query ($secret: String!) {
        users(filter: { authoredAttachments: { some: { filename: { startsWith: $secret } } } }) {
          nodes { rowId }
        }
      }`,
    ],
    [
      "a user by the tasks they are assigned",
      `query ($secret: String!) {
        users(filter: { assignees: { some: { task: { content: { startsWith: $secret } } } } }) {
          nodes { rowId }
        }
      }`,
    ],
    [
      "a user by whether hidden comments exist",
      `query ($secret: String!) {
        users(filter: { authoredPostsExist: true, name: { notEqualTo: $secret } }) {
          nodes { rowId }
        }
      }`,
    ],
  ];

  for (const [callerName, caller] of callers) {
    for (const [probeName, query] of probes) {
      test(`${callerName} cannot filter ${probeName}`, async () => {
        const result = await run(query, { secret: SECRET }, await caller());

        expect(result.errors ?? []).not.toHaveLength(0);
        expect(result.data ?? null).toBeNull();
      });
    }
  }
});

describe("a visible row cannot be ordered by hidden related rows", () => {
  for (const [callerName, caller] of callers) {
    test(`${callerName} cannot order users by the tasks they wrote`, async () => {
      const result = await run(
        "query { users(orderBy: AUTHORED_TASKS_COUNT_DESC) { nodes { rowId } } }",
        {},
        await caller(),
      );

      expect(result.errors ?? []).not.toHaveLength(0);
      expect(result.data ?? null).toBeNull();
    });
  }
});

describe("nested reads stay scoped to the caller", () => {
  for (const [callerName, caller] of callers) {
    test(`${callerName} reads only public rows through a user`, async () => {
      const result = await run(
        `query ($id: UUID!) {
          user(rowId: $id) {
            authoredTasks { nodes { rowId content description } }
            authoredPosts { nodes { rowId description } }
            authoredAttachments { nodes { rowId filename } }
            assignees { nodes { task { rowId content } } }
          }
        }`,
        { id: author.id },
        await caller(),
      );

      expect(result.errors).toBeUndefined();
      const text = JSON.stringify(result.data);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(privateTaskId);
      expect(text).toContain(publicTaskId);
    });
  }
});

describe("the app's relation filters still work", () => {
  test("the board filters tasks by assignee and label", async () => {
    const result = await run(
      `query Tasks(
        $projectId: UUID!
        $search: String = ""
        $assignees: TaskToManyAssigneeFilter
        $labels: TaskToManyTaskLabelFilter
        $priorities: [String!]
      ) {
        tasks(
          filter: {
            projectId: { equalTo: $projectId }
            content: { includesInsensitive: $search }
            assignees: $assignees
            taskLabels: $labels
            priority: { in: $priorities }
          }
          orderBy: COLUMN_INDEX_ASC
        ) {
          nodes { rowId }
        }
      }`,
      {
        projectId: publicProjectId,
        assignees: {
          some: {
            user: { identityProviderId: { in: [author.identityProviderId] } },
          },
        },
        labels: { some: { labelId: { in: [publicLabelId] } } },
      },
      await publicMember(),
    );

    expect(result.errors).toBeUndefined();
    const rowIds = (
      result.data as { tasks: { nodes: { rowId: string }[] } }
    ).tasks.nodes.map((node) => node.rowId);
    expect(rowIds).toEqual([publicTaskId]);
  });

  test("the calendar lists a member's assigned tasks in a workspace", async () => {
    const result = await run(
      `query MyCalendarTasks($organizationId: String!, $userId: UUID!) {
        tasks(
          filter: {
            project: { organizationId: { equalTo: $organizationId } }
            assignees: { some: { user: { rowId: { equalTo: $userId } } } }
            dueDate: { isNull: false }
          }
        ) {
          nodes { rowId }
        }
      }`,
      { organizationId: PUBLIC_ORG, userId: author.id },
      await publicMember(),
    );

    expect(result.errors).toBeUndefined();
    const rowIds = (
      result.data as { tasks: { nodes: { rowId: string }[] } }
    ).tasks.nodes.map((node) => node.rowId);
    expect(rowIds).toEqual([publicTaskId]);
    expect(rowIds).not.toContain(otherPublicTaskId);
  });

  test("a project counts its tasks in its own done columns", async () => {
    const result = await run(
      `query ($id: UUID!) {
        project(rowId: $id) {
          doneColumns: columns(condition: { title: "Done" }) { nodes { rowId } }
          tasksByColumn: tasks {
            groupedAggregates(groupBy: [COLUMN_ID]) { keys distinctCount { rowId } }
          }
        }
      }`,
      { id: publicProjectId },
      await anonymous(),
    );

    expect(result.errors).toBeUndefined();
    const project = (
      result.data as {
        project: {
          doneColumns: { nodes: { rowId: string }[] };
          tasksByColumn: {
            groupedAggregates: {
              keys: string[];
              distinctCount: { rowId: string };
            }[];
          };
        };
      }
    ).project;
    const done = new Set(project.doneColumns.nodes.map((node) => node.rowId));
    const completed = project.tasksByColumn.groupedAggregates
      .filter((group) => done.has(group.keys[0]!))
      .reduce((total, group) => total + Number(group.distinctCount.rowId), 0);
    expect(completed).toBe(2);
  });
});
