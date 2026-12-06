/**
 * Integration tests for the "Download your data" export against a real
 * Postgres (requires DATABASE_URL): service-key auth, the document's shape,
 * scoping to the given personal workspace, no credentials or stored-file
 * links, the empty cases, and streaming valid JSON across several pages.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { getTableName, inArray, sql } from "drizzle-orm";

import { createAccountExportRoutes } from "lib/accountExport/accountExportRoutes";
import {
  EXPORT_PAGE_SIZE,
  NOT_EXPORTED_TABLES,
  NOT_INCLUDED,
  exportedTables,
} from "lib/accountExport/buildAccountExport";
import { dbPool } from "lib/db/db";
import {
  apiToken,
  assignees,
  attachments,
  calendarFeedToken,
  columns,
  emojis,
  labels,
  notificationPreferences,
  posts,
  projectColumns,
  projects,
  settings,
  taskLabels,
  tasks,
  userPreferences,
  users,
  webhookEndpoint,
} from "lib/db/schema";

const KEY = "export-service-key-for-tests";

const GK_USER = randomUUID();
const GK_OTHER = randomUUID();
const PERSONAL_ORG = randomUUID();
const TEAM_ORG = randomUUID();
const EMPTY_ORG = randomUUID();

const STORED_FILE_URL =
  "https://api.runa.omni.dev/api/attachments/file/runa%2Forg%2Ftask%2FSTOREDFILEHASH.png";

// Secrets and private paths seeded into the database that must never reach
// an export
const SECRETS = {
  apiTokenHash: `API-TOKEN-HASH-${randomUUID()}`,
  feedTokenHash: `FEED-TOKEN-HASH-${randomUUID()}`,
  webhookSecret: `WEBHOOK-SECRET-${randomUUID()}`,
  webhookPath: "SECRETWEBHOOKPATH",
  attachmentKey: "runa/org/task/ATTACHMENTSTORAGEKEY.pdf",
  backgroundKey: "runa/org/project/BACKGROUNDSTORAGEKEY.png",
  storedFileHash: "STOREDFILEHASH",
  thumbnail: "THUMBNAILSTORAGEKEY",
};

const TEAM_ONLY = `TEAM-ONLY-${randomUUID()}`;
const TEAM_AUTHORED = `TEAM-AUTHORED-${randomUUID()}`;
const TEAM_COMMENT = `TEAM-COMMENT-${randomUUID()}`;

// Enough tasks to span several pages of the paged reads
const TASK_COUNT = EXPORT_PAGE_SIZE * 2 + 21;

let userRowId: string;
let personalProjectId: string;

const app = (serviceKey: () => string | undefined = () => KEY) =>
  createAccountExportRoutes({ serviceKey });

const call = (
  path: string,
  headers: Record<string, string> = { authorization: `Bearer ${KEY}` },
  routes = app(),
) => routes.handle(new Request(`http://localhost${path}`, { headers }));

const exportPath = (
  userId: string = GK_USER,
  workspaceId: string | null = PERSONAL_ORG,
) =>
  workspaceId
    ? `/account-export/${userId}?personalWorkspaceId=${workspaceId}`
    : `/account-export/${userId}`;

/** A project (with its status and one board column) in an organization */
const seedProject = async (organizationId: string, slug: string) => {
  const [status] = await dbPool
    .insert(projectColumns)
    .values({ organizationId, title: "Active", index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: `Project ${slug}`,
      slug,
      organizationId,
      projectColumnId: status.id,
      columnIndex: "a0",
      image: STORED_FILE_URL,
      background: { kind: "image", assetId: SECRETS.backgroundKey },
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "To do", projectId: project.id, index: "a0" })
    .returning();
  return { project, column };
};

const cleanup = async () => {
  const orgs = [PERSONAL_ORG, TEAM_ORG, EMPTY_ORG];
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
  await dbPool.delete(labels).where(inArray(labels.organizationId, orgs));
  await dbPool.delete(settings).where(inArray(settings.organizationId, orgs));
  await dbPool.delete(apiToken).where(inArray(apiToken.organizationId, orgs));
  await dbPool
    .delete(calendarFeedToken)
    .where(inArray(calendarFeedToken.organizationId, orgs));
  await dbPool
    .delete(webhookEndpoint)
    .where(inArray(webhookEndpoint.organizationId, orgs));
  await dbPool
    .delete(users)
    .where(inArray(users.identityProviderId, [GK_USER, GK_OTHER]));
};

beforeAll(async () => {
  await cleanup();

  const [user, other] = await dbPool
    .insert(users)
    .values([
      {
        identityProviderId: GK_USER,
        name: "Export Person",
        email: `export-${GK_USER}@example.com`,
        avatarUrl: "https://cdn.example.com/avatar.png?X-Amz-Signature=abc",
      },
      {
        identityProviderId: GK_OTHER,
        name: "Someone Else",
        email: `export-${GK_OTHER}@example.com`,
      },
    ])
    .returning();
  userRowId = user.id;

  await dbPool.insert(settings).values({ organizationId: PERSONAL_ORG });
  const { project, column } = await seedProject(PERSONAL_ORG, "personal");
  personalProjectId = project.id;

  const seeded = await dbPool
    .insert(tasks)
    .values(
      Array.from({ length: TASK_COUNT }, (_, i) => ({
        content: `Task ${i}`,
        description:
          i === 0 ? `<p>See <img src="${STORED_FILE_URL}"></p>` : "<p></p>",
        projectId: project.id,
        columnId: column.id,
        columnIndex: `a${String(i).padStart(5, "0")}`,
        authorId: user.id,
        dueDate: "2026-04-05T06:07:08.000Z",
      })),
    )
    .returning({ id: tasks.id });
  const firstTask = seeded[0].id;

  // Assigned to every task, so the composite-key paging spans pages too
  await dbPool
    .insert(assignees)
    .values(seeded.map(({ id }) => ({ taskId: id, userId: user.id })));
  const [label] = await dbPool
    .insert(labels)
    .values({ name: "Urgent", color: "red", organizationId: PERSONAL_ORG })
    .returning();
  await dbPool
    .insert(taskLabels)
    .values({ taskId: firstTask, labelId: label.id });
  const [post] = await dbPool
    .insert(posts)
    .values({
      taskId: firstTask,
      authorId: user.id,
      description: `Screenshot: ![shot](${STORED_FILE_URL})`,
    })
    .returning();
  await dbPool
    .insert(emojis)
    .values({ postId: post.id, userId: user.id, emoji: "+1" });
  await dbPool.insert(attachments).values({
    taskId: firstTask,
    authorId: user.id,
    organizationId: PERSONAL_ORG,
    filename: "spec.pdf",
    mimeType: "application/pdf",
    fileSize: 4321,
    kind: "file",
    storageKey: SECRETS.attachmentKey,
    url: `https://api.runa.omni.dev/api/attachments/file/${encodeURIComponent(SECRETS.attachmentKey)}`,
    metadata: {
      thumbnailUrl: `https://api.runa.omni.dev/api/attachments/file/${SECRETS.thumbnail}.webp`,
      thumbnailWidth: 320,
    },
  });

  await dbPool.insert(notificationPreferences).values({
    userId: user.id,
    emailTaskMention: false,
  });
  await dbPool.insert(userPreferences).values({
    userId: user.id,
    projectId: project.id,
    viewMode: "list",
  });

  await dbPool.insert(apiToken).values({
    organizationId: PERSONAL_ORG,
    name: "CI token",
    tokenHash: SECRETS.apiTokenHash,
    scopes: ["task:read"],
    createdBy: GK_USER,
  });
  await dbPool.insert(calendarFeedToken).values({
    organizationId: PERSONAL_ORG,
    userId: user.id,
    tokenHash: SECRETS.feedTokenHash,
    createdBy: GK_USER,
  });
  await dbPool.insert(webhookEndpoint).values({
    organizationId: PERSONAL_ORG,
    url: `https://hooks.example.com/services/${SECRETS.webhookPath}`,
    secret: SECRETS.webhookSecret,
    createdBy: GK_USER,
  });

  // A team workspace the person belongs to: only what they wrote there is
  // theirs to export
  const team = await seedProject(TEAM_ORG, "team");
  const [teamTask, authoredTeamTask] = await dbPool
    .insert(tasks)
    .values([
      {
        content: TEAM_ONLY,
        description: TEAM_ONLY,
        projectId: team.project.id,
        columnId: team.column.id,
        columnIndex: "a0",
        authorId: other.id,
      },
      {
        content: TEAM_AUTHORED,
        description: "",
        projectId: team.project.id,
        columnId: team.column.id,
        columnIndex: "a1",
        authorId: user.id,
      },
    ])
    .returning();
  await dbPool.insert(posts).values([
    { taskId: teamTask.id, authorId: user.id, description: TEAM_COMMENT },
    { taskId: teamTask.id, authorId: other.id, description: TEAM_ONLY },
  ]);
  await dbPool
    .insert(assignees)
    .values({ taskId: authoredTeamTask.id, userId: user.id });
}, 120_000);

afterAll(async () => {
  await cleanup();
});

describe("account export auth", () => {
  test("refuses every call while the key is unset or blank", async () => {
    for (const key of [undefined, "", "   "]) {
      const res = await call(
        exportPath(),
        undefined,
        app(() => key),
      );
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: "Account export is unavailable",
      });
    }
  });

  test("reads the key from the environment on every request", async () => {
    const routes = createAccountExportRoutes();
    const previous = process.env.ACCOUNT_EXPORT_SERVICE_KEY;
    try {
      delete process.env.ACCOUNT_EXPORT_SERVICE_KEY;
      expect((await call(exportPath(), undefined, routes)).status).toBe(503);

      process.env.ACCOUNT_EXPORT_SERVICE_KEY = KEY;
      const res = await call(exportPath(GK_OTHER, null), undefined, routes);
      expect(res.status).toBe(200);
      await res.text();
    } finally {
      if (previous === undefined) delete process.env.ACCOUNT_EXPORT_SERVICE_KEY;
      else process.env.ACCOUNT_EXPORT_SERVICE_KEY = previous;
    }
  });

  test("a missing or wrong key is a 401", async () => {
    const attempts: Record<string, string>[] = [
      {},
      { authorization: "Bearer wrong-key" },
      { authorization: `Bearer ${KEY}x` },
      { authorization: KEY },
      { authorization: `Basic ${KEY}` },
      { authorization: "Bearer " },
      // The key in any other header is not accepted
      { "x-api-key": KEY },
    ];
    for (const headers of attempts) {
      const res = await call(exportPath(), headers);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("user sessions, JWTs, and workspace API tokens are refused", async () => {
    const userJwt = [
      Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
        "base64url",
      ),
      Buffer.from(JSON.stringify({ sub: GK_USER })).toString("base64url"),
      "signature",
    ].join(".");

    for (const token of [userJwt, "opaque-session-token", "runa_apitoken"]) {
      const res = await call(exportPath(), {
        authorization: `Bearer ${token}`,
      });
      expect(res.status).toBe(401);
    }
  });

  test("ids must be UUIDs", async () => {
    expect((await call(exportPath("not-a-uuid"))).status).toBe(400);
    expect((await call(exportPath(GK_USER, "org_123"))).status).toBe(400);
  });

  test("a database failure is a generic 500", async () => {
    const unreachable = {
      select: () => {
        throw new Error("connection refused at db-host:5432");
      },
    };
    const routes = createAccountExportRoutes({
      // biome-ignore lint/suspicious/noExplicitAny: a client whose every read fails
      db: unreachable as any,
      serviceKey: () => KEY,
    });
    const res = await call(exportPath(), undefined, routes);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("db-host");
    expect(JSON.parse(text)).toEqual({
      error: "Account export failed, try again later",
    });
  });

  test("a failure part way through breaks the stream", async () => {
    let reads = 0;
    const failing = new Proxy(dbPool, {
      get(target, prop, receiver) {
        if (prop === "select") {
          return (...args: unknown[]) => {
            reads++;
            if (reads > 4) throw new Error("connection lost");
            // biome-ignore lint/suspicious/noExplicitAny: forwarding to the real client
            return (target.select as any)(...args);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const routes = createAccountExportRoutes({
      db: failing,
      serviceKey: () => KEY,
    });

    const res = await call(exportPath(), undefined, routes);
    expect(res.status).toBe(200);
    // The truncated body is never handed over as a complete document
    await expect(res.text()).rejects.toThrow();
  });
});

describe("account export document", () => {
  let res: Response;
  let raw: string;
  let chunkCount = 0;
  // biome-ignore lint/suspicious/noExplicitAny: parsed export document
  let doc: any;

  beforeAll(async () => {
    res = await call(exportPath());
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    raw = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunkCount++;
      raw += decoder.decode(value, { stream: true });
    }
    doc = JSON.parse(raw);
  }, 120_000);

  test("is streamed JSON with no Content-Length", () => {
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toStartWith("application/json");
    expect(res.headers.get("content-length")).toBeNull();
    expect(chunkCount).toBeGreaterThan(3);
  });

  test("has the contract's shape", () => {
    expect(Object.keys(doc)).toEqual([
      "product",
      "exportedAt",
      "user",
      "workspace",
      "notIncluded",
    ]);
    expect(doc.product).toBe("Runa");
    expect(new Date(doc.exportedAt).toISOString()).toBe(doc.exportedAt);
    expect(doc.notIncluded).toEqual(NOT_INCLUDED);
    for (const entry of doc.notIncluded) {
      expect(Object.keys(entry)).toEqual(["what", "how"]);
    }
    expect(doc.workspace.organizationId).toBe(PERSONAL_ORG);
  });

  test("lists the person's own records in every workspace", () => {
    const { user } = doc;
    expect(user.userId).toBe(GK_USER);
    expect(user.profile).toMatchObject({
      id: userRowId,
      identityProviderId: GK_USER,
      name: "Export Person",
      // A signed avatar link is never exported
      avatarUrl: null,
    });
    expect(user.notificationPreferences[0].emailTaskMention).toBe(false);
    expect(user.projectPreferences[0]).toMatchObject({
      projectId: personalProjectId,
      viewMode: "list",
    });
    expect(user.assignments).toHaveLength(TASK_COUNT + 1);
    expect(user.authoredTasks).toHaveLength(TASK_COUNT + 1);
    expect(
      user.authoredTasks.some(
        (task: { content: string }) => task.content === TEAM_AUTHORED,
      ),
    ).toBe(true);
    expect(
      user.comments.map((c: { description: string }) => c.description),
    ).toContain(TEAM_COMMENT);
    expect(user.reactions[0].emoji).toBe("+1");
    expect(user.uploadedAttachments[0].filename).toBe("spec.pdf");
    expect(user.calendarFeeds).toHaveLength(1);
  });

  test("pages through every row of a large table", () => {
    const { workspace } = doc;
    expect(workspace.tasks).toHaveLength(TASK_COUNT);
    const ids = new Set(workspace.tasks.map((t: { id: string }) => t.id));
    expect(ids.size).toBe(TASK_COUNT);
  });

  test("exports the workspace in camelCase with ISO dates", () => {
    const { workspace } = doc;
    expect(workspace.settings).toHaveLength(1);
    expect(workspace.projectStatuses[0].title).toBe("Active");
    expect(workspace.projects[0]).toMatchObject({
      name: "Project personal",
      organizationId: PERSONAL_ORG,
    });
    expect(workspace.boardColumns[0].title).toBe("To do");
    expect(workspace.labels[0].name).toBe("Urgent");
    expect(workspace.taskLabels).toHaveLength(1);
    expect(workspace.taskAssignees).toHaveLength(TASK_COUNT);
    const pairs = new Set(
      workspace.taskAssignees.map(
        (a: { taskId: string; userId: string }) => `${a.taskId}:${a.userId}`,
      ),
    );
    expect(pairs.size).toBe(TASK_COUNT);
    expect(workspace.comments).toHaveLength(1);
    expect(workspace.reactions).toHaveLength(1);

    const task = workspace.tasks.find(
      (t: { content: string }) => t.content === "Task 0",
    );
    expect(task.dueDate).toBe("2026-04-05T06:07:08.000Z");
    expect(task.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(task.number).toBeGreaterThan(0);
  });

  test("lists files, tokens, and webhooks without credentials or file links", () => {
    const { workspace } = doc;
    expect(workspace.attachments[0]).toMatchObject({
      filename: "spec.pdf",
      mimeType: "application/pdf",
      fileSize: 4321,
      metadata: { thumbnailWidth: 320 },
    });
    expect(workspace.attachments[0]).not.toHaveProperty("url");
    expect(workspace.attachments[0]).not.toHaveProperty("storageKey");
    expect(workspace.projects[0].image).toBeNull();
    expect(workspace.projects[0].background).toEqual({ kind: "image" });

    expect(workspace.apiTokens[0]).toMatchObject({
      name: "CI token",
      scopes: ["task:read"],
    });
    expect(workspace.apiTokens[0]).not.toHaveProperty("tokenHash");
    expect(workspace.calendarFeeds[0]).not.toHaveProperty("tokenHash");
    expect(workspace.webhookEndpoints[0]).toMatchObject({
      url: "https://hooks.example.com",
    });
    expect(workspace.webhookEndpoints[0]).not.toHaveProperty("secret");

    // Pasted file links are masked in rich text
    const task = workspace.tasks.find(
      (t: { content: string }) => t.content === "Task 0",
    );
    expect(task.description).toBe(
      '<p>See <img src="[attachment not included]"></p>',
    );

    for (const secret of Object.values(SECRETS)) {
      expect(raw).not.toContain(secret);
    }
    expect(raw).not.toContain("/api/attachments/file/");
    expect(raw).not.toContain("X-Amz-Signature");
  });

  test("holds only the given workspace's content", () => {
    expect(doc.workspace.projects).toHaveLength(1);
    // The other person's team task and comment appear nowhere
    expect(raw).not.toContain(TEAM_ONLY);
    // What the person wrote in the team workspace is listed under user only
    const workspaceText = JSON.stringify(doc.workspace);
    expect(workspaceText).not.toContain(TEAM_AUTHORED);
    expect(workspaceText).not.toContain(TEAM_COMMENT);
  });
});

describe("account export empty cases", () => {
  test("a person who never used Runa", async () => {
    const stranger = randomUUID();
    const res = await call(exportPath(stranger, null));
    expect(res.status).toBe(200);
    const doc = JSON.parse(await res.text());
    expect(doc.user.userId).toBe(stranger);
    expect(doc.user.profile).toBeNull();
    expect(doc.user.authoredTasks).toEqual([]);
    expect(doc.user.comments).toEqual([]);
    expect(doc.workspace).toBeNull();
  });

  test("a personal workspace with nothing in it", async () => {
    const res = await call(exportPath(GK_OTHER, EMPTY_ORG));
    const doc = JSON.parse(await res.text());
    expect(doc.workspace.organizationId).toBe(EMPTY_ORG);
    expect(doc.workspace.projects).toEqual([]);
    expect(doc.workspace.tasks).toEqual([]);
    expect(doc.workspace.settings).toEqual([]);
  });
});

test("every table in the database is exported or deliberately left out", async () => {
  const covered = new Set<string>([
    ...exportedTables().map((table) => getTableName(table)),
    ...NOT_EXPORTED_TABLES,
  ]);
  const { rows } = await dbPool.execute<{ table_name: string }>(
    sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
  );
  const missing = rows
    .map((row) => row.table_name)
    .filter((name) => !covered.has(name));
  expect(missing).toEqual([]);
});
