/**
 * Product project grants end to end through the product routes, against a
 * real Postgres (requires DATABASE_URL). Warden and Gatekeeper are faked at
 * their seams: `hasProjectRelation` answers from a fixed membership list and
 * `verifyJwt` from fixed claims, so each refusal below comes from the routes
 * or the grant service, never from a missing service
 */

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { createHash, randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import { dbPool } from "lib/db/db";
import {
  columns,
  posts,
  productProjectGrant,
  productTaskRequest,
  projectColumns,
  projects,
  tasks,
  users,
} from "lib/db/schema";
import { createProductGrantService } from "lib/products/grants";
import { createProductRoutes } from "lib/products/productRoutes";
import { FIRST_PARTY_PRODUCTS } from "lib/products/registry";

const KEY = `halcyon-key-${randomUUID()}`;
const SERVICE_KEYS = JSON.stringify({
  halcyon: createHash("sha256").update(KEY).digest("hex"),
});
const HALCYON_AUD = "https://api.halcyon.omni.dev";
const SERVICE_SUB =
  FIRST_PARTY_PRODUCTS.halcyon!.serviceUser.identityProviderId;

const ORG_A = `product-grants-a-${randomUUID()}`;
const ORG_B = `product-grants-b-${randomUUID()}`;
const MEMBER_A = randomUUID();
const OUTSIDER = randomUUID();

/** Member tokens the fake Gatekeeper accepts, by token string */
const TOKENS: Record<string, { sub: string; aud: string }> = {
  "member-a": { sub: MEMBER_A, aud: HALCYON_AUD },
  "member-a-wrong-aud": { sub: MEMBER_A, aud: "https://mcp.runa.omni.dev" },
  outsider: { sub: OUTSIDER, aud: HALCYON_AUD },
};

/** Warden relations the fake answers yes to: `<member>:<project>` */
const memberships = new Set<string>();

const emitted: { type: string; data: Record<string, unknown> }[] = [];
let withinLimit = true;

const service = createProductGrantService({
  db: dbPool,
  hasProjectRelation: async (memberId, projectId) =>
    memberships.has(`${memberId}:${projectId}`),
  withinTaskLimit: async () => withinLimit,
  emit: async (event) => {
    emitted.push(event as (typeof emitted)[number]);
  },
  indexTask: async () => undefined,
  indexComment: async () => undefined,
});

let configuredKeys: string | undefined = SERVICE_KEYS;

const app = createProductRoutes({
  service,
  serviceKeys: () => configuredKeys,
  verifyJwt: async (token) => {
    const claims = TOKENS[token];
    if (!claims) throw new Error("invalid signature");
    return claims;
  },
});

const call = async (
  method: string,
  path: string,
  opts: {
    key?: string | null;
    member?: string;
    body?: unknown;
    idempotencyKey?: string;
  } = {},
) => {
  const headers: Record<string, string> = {};
  const key = opts.key === undefined ? KEY : opts.key;
  if (key) headers.authorization = `Bearer ${key}`;
  if (opts.member) headers["x-runa-member-token"] = opts.member;
  if (opts.idempotencyKey !== undefined) {
    headers["idempotency-key"] = opts.idempotencyKey;
  }
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  );
  return {
    status: response.status,
    // biome-ignore lint/suspicious/noExplicitAny: response bodies vary per route
    body: (await response.json().catch(() => null)) as Record<string, any>,
  };
};

interface Board {
  projectId: string;
  columnId: string;
  otherColumnId: string;
}

let boardA: Board;
let boardB: Board;
let humanTaskId: string;
let createdServiceUser = false;

const seedBoard = async (organizationId: string): Promise<Board> => {
  const [status] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: `Site fixes ${organizationId.slice(-6)}`,
      prefix: "FIX",
      slug: `fixes-${randomUUID()}`,
      organizationId,
      projectColumnId: status!.id,
      columnIndex: "a0",
    })
    .returning();
  const [todo, doing] = await dbPool
    .insert(columns)
    .values([
      { title: "Todo", projectId: project!.id, index: "a0" },
      { title: "Doing", projectId: project!.id, index: "a1" },
    ])
    .returning();
  return {
    projectId: project!.id,
    columnId: todo!.id,
    otherColumnId: doing!.id,
  };
};

beforeAll(async () => {
  const [existing] = await dbPool
    .select({ id: users.id })
    .from(users)
    .where(eq(users.identityProviderId, SERVICE_SUB));
  createdServiceUser = !existing;

  boardA = await seedBoard(ORG_A);
  boardB = await seedBoard(ORG_B);
  memberships.add(`${MEMBER_A}:${boardA.projectId}`);
  // the same person is a member of a project in another workspace too
  memberships.add(`${MEMBER_A}:${boardB.projectId}`);

  const [human] = await dbPool
    .insert(users)
    .values({
      identityProviderId: MEMBER_A,
      name: "Member A",
      email: `${MEMBER_A}@example.com`,
    })
    .returning();
  const [task] = await dbPool
    .insert(tasks)
    .values({
      content: "<p>Written by a person</p>",
      description: "",
      projectId: boardA.projectId,
      columnId: boardA.columnId,
      columnIndex: "a0",
      authorId: human!.id,
    })
    .returning();
  humanTaskId = task!.id;
});

beforeEach(async () => {
  configuredKeys = SERVICE_KEYS;
  withinLimit = true;
  emitted.length = 0;
  await dbPool
    .delete(productProjectGrant)
    .where(inArray(productProjectGrant.organizationId, [ORG_A, ORG_B]));
});

afterAll(async () => {
  await dbPool
    .delete(projects)
    .where(inArray(projects.organizationId, [ORG_A, ORG_B]));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, [ORG_A, ORG_B]));
  await dbPool.delete(users).where(eq(users.identityProviderId, MEMBER_A));
  if (createdServiceUser) {
    await dbPool.delete(users).where(eq(users.identityProviderId, SERVICE_SUB));
  }
});

const grantA = (member = "member-a", overrides: Record<string, string> = {}) =>
  call("POST", "/products/grants", {
    member,
    body: {
      organizationId: ORG_A,
      projectId: boardA.projectId,
      columnId: boardA.columnId,
      ...overrides,
    },
  });

describe("product authentication", () => {
  test("a wrong key is refused", async () => {
    const result = await call("POST", "/products/grants", {
      key: "not-the-key",
      member: "member-a",
      body: {
        organizationId: ORG_A,
        projectId: boardA.projectId,
        columnId: boardA.columnId,
      },
    });
    expect(result.status).toBe(401);
    expect(result.body).toEqual({ error: "Unauthorized" });
  });

  test("no key is refused", async () => {
    const result = await call(
      "GET",
      `/products/projects?organizationId=${ORG_A}`,
      { key: null, member: "member-a" },
    );
    expect(result.status).toBe(401);
  });

  test("with no keys configured every call is refused", async () => {
    configuredKeys = undefined;
    const result = await grantA();
    expect(result.status).toBe(503);
    expect(result.body).toEqual({ error: "Product access is unavailable" });
  });
});

describe("granting a project", () => {
  test("a member token for another audience is refused", async () => {
    const result = await grantA("member-a-wrong-aud");
    expect(result.status).toBe(403);
    expect(
      await dbPool
        .select()
        .from(productProjectGrant)
        .where(eq(productProjectGrant.organizationId, ORG_A)),
    ).toHaveLength(0);
  });

  test("a missing or forged member token is refused", async () => {
    expect(
      (
        await call("POST", "/products/grants", {
          body: {
            organizationId: ORG_A,
            projectId: boardA.projectId,
            columnId: boardA.columnId,
          },
        })
      ).status,
    ).toBe(403);
    expect((await grantA("forged")).status).toBe(403);
  });

  test("a member without access to the project is refused", async () => {
    const result = await grantA("outsider");
    expect(result.status).toBe(403);
  });

  test("a project of another workspace is not found, even for its member", async () => {
    const result = await grantA("member-a", {
      projectId: boardB.projectId,
      columnId: boardB.columnId,
    });
    expect(result.status).toBe(404);
    expect(
      await dbPool
        .select()
        .from(productProjectGrant)
        .where(eq(productProjectGrant.projectId, boardB.projectId)),
    ).toHaveLength(0);
  });

  test("a column of another project is not found", async () => {
    const result = await grantA("member-a", { columnId: boardB.columnId });
    expect(result.status).toBe(404);
  });

  test("a member grants, and granting again returns the same grant", async () => {
    const first = await grantA();
    expect(first.status).toBe(200);
    expect(first.body.grant).toMatchObject({
      organizationId: ORG_A,
      projectId: boardA.projectId,
      columnId: boardA.columnId,
    });

    const again = await grantA("member-a", { columnId: boardA.otherColumnId });
    expect(again.body.grant.id).toBe(first.body.grant.id);
    expect(again.body.grant.columnId).toBe(boardA.otherColumnId);

    const rows = await dbPool
      .select()
      .from(productProjectGrant)
      .where(eq(productProjectGrant.projectId, boardA.projectId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ product: "halcyon", grantedBy: MEMBER_A });
  });

  test("listing shows only the workspace's projects the member can reach, with grants", async () => {
    await grantA();
    const result = await call(
      "GET",
      `/products/projects?organizationId=${ORG_A}`,
      { member: "member-a" },
    );
    expect(result.status).toBe(200);
    expect(result.body.projects).toHaveLength(1);
    expect(result.body.projects[0]).toMatchObject({
      id: boardA.projectId,
      columns: [
        { id: boardA.columnId, title: "Todo" },
        { id: boardA.otherColumnId, title: "Doing" },
      ],
      grant: { columnId: boardA.columnId },
    });

    const outsider = await call(
      "GET",
      `/products/projects?organizationId=${ORG_A}`,
      { member: "outsider" },
    );
    expect(outsider.body.projects).toEqual([]);

    const wrongAudience = await call(
      "GET",
      `/products/projects?organizationId=${ORG_A}`,
      { member: "member-a-wrong-aud" },
    );
    expect(wrongAudience.status).toBe(403);
  });
});

describe("filing tasks and comments", () => {
  test("a task lands in the granted column, authored by the product, with text escaped", async () => {
    const { body: granted } = await grantA();
    const result = await call(
      "POST",
      `/products/grants/${granted.grant.id}/tasks`,
      {
        body: {
          title: "Halcyon: image without alt text on /about",
          description: 'Suggested fix:\n<img src="hero.jpg" alt="">',
        },
      },
    );
    expect(result.status).toBe(200);

    const [task] = await dbPool
      .select()
      .from(tasks)
      .where(eq(tasks.id, result.body.task.id));
    expect(task).toMatchObject({
      projectId: boardA.projectId,
      columnId: boardA.columnId,
      content: "<p>Halcyon: image without alt text on /about</p>",
      description:
        "<p>Suggested fix:</p><p>&lt;img src=&quot;hero.jpg&quot; alt=&quot;&quot;&gt;</p>",
    });
    // after the person's task already in the column
    expect(task!.columnIndex > "a0").toBe(true);

    const [author] = await dbPool
      .select()
      .from(users)
      .where(eq(users.id, task!.authorId!));
    expect(author).toMatchObject({
      identityProviderId: SERVICE_SUB,
      name: "Halcyon",
      email: "halcyon-forge@omni.dev",
    });

    expect(emitted.map((event) => event.type)).toEqual(["runa.task.created"]);
    expect(emitted[0]!.data).toMatchObject({ organizationId: ORG_A });
  });

  test("the product comments on its own task", async () => {
    const { body: granted } = await grantA();
    const { body: filed } = await call(
      "POST",
      `/products/grants/${granted.grant.id}/tasks`,
      { body: { title: "Check the heading order" } },
    );

    const result = await call(
      "POST",
      `/products/tasks/${filed.task.id}/comments`,
      { body: { body: "Halcyon no longer finds this issue" } },
    );
    expect(result.status).toBe(200);

    const [post] = await dbPool
      .select()
      .from(posts)
      .where(eq(posts.id, result.body.comment.id));
    expect(post?.description).toBe("<p>Halcyon no longer finds this issue</p>");
    expect(emitted.map((event) => event.type)).toEqual([
      "runa.task.created",
      "runa.post.created",
    ]);
  });

  test("the product cannot comment on a person's task", async () => {
    await grantA();
    const result = await call(
      "POST",
      `/products/tasks/${humanTaskId}/comments`,
      {
        body: { body: "Not mine" },
      },
    );
    expect(result.status).toBe(404);
  });

  test("a revoked grant files nothing and comments nowhere", async () => {
    const { body: granted } = await grantA();
    const { body: filed } = await call(
      "POST",
      `/products/grants/${granted.grant.id}/tasks`,
      { body: { title: "Before revoking" } },
    );

    const revoke = await call("DELETE", `/products/grants/${granted.grant.id}`);
    expect(revoke.body).toEqual({ revoked: true });
    expect(
      (await call("DELETE", `/products/grants/${granted.grant.id}`)).body,
    ).toEqual({ revoked: false });

    const task = await call(
      "POST",
      `/products/grants/${granted.grant.id}/tasks`,
      { body: { title: "After revoking" } },
    );
    expect(task.status).toBe(404);

    const comment = await call(
      "POST",
      `/products/tasks/${filed.task.id}/comments`,
      { body: { body: "After revoking" } },
    );
    expect(comment.status).toBe(404);
  });

  test("an unknown or malformed grant id is not found", async () => {
    for (const id of [randomUUID(), "not-a-uuid"]) {
      const result = await call("POST", `/products/grants/${id}/tasks`, {
        body: { title: "Nowhere" },
      });
      expect(result.status).toBe(404);
    }
  });

  test("a workspace at its task limit gets no task", async () => {
    const { body: granted } = await grantA();
    const tasksInColumn = () =>
      dbPool
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.projectId, boardA.projectId),
            eq(tasks.columnId, boardA.columnId),
          ),
        );
    const before = (await tasksInColumn()).length;
    withinLimit = false;
    const result = await call(
      "POST",
      `/products/grants/${granted.grant.id}/tasks`,
      { body: { title: "Over the limit" } },
    );
    expect(result.status).toBe(409);
    expect(await tasksInColumn()).toHaveLength(before);
  });

  test("deleting the granted column ends the grant", async () => {
    const { body: granted } = await grantA("member-a", {
      columnId: boardA.otherColumnId,
    });
    await dbPool.delete(columns).where(eq(columns.id, boardA.otherColumnId));
    const rows = await dbPool
      .select()
      .from(productProjectGrant)
      .where(eq(productProjectGrant.id, granted.grant.id));
    expect(rows).toHaveLength(0);
  });
});

describe("filing a task with an idempotency key", () => {
  const fileTask = (
    grantId: string,
    idempotencyKey?: string,
    title = "Retry",
  ) =>
    call("POST", `/products/grants/${grantId}/tasks`, {
      body: { title },
      idempotencyKey,
    });

  const tasksTitled = (title: string) =>
    dbPool
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, boardA.projectId),
          eq(tasks.content, `<p>${title}</p>`),
        ),
      );

  test("a replay returns the task filed first and files nothing", async () => {
    const { body: granted } = await grantA();
    const key = `link-${randomUUID()}`;

    const first = await fileTask(granted.grant.id, key, "Replayed task");
    expect(first.status).toBe(200);
    const again = await fileTask(granted.grant.id, key, "Replayed task");
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);

    expect(await tasksTitled("Replayed task")).toHaveLength(1);
    // the replay announces nothing
    expect(emitted.map((event) => event.type)).toEqual(["runa.task.created"]);
  });

  test("a replay is answered even at the task limit", async () => {
    const { body: granted } = await grantA();
    const key = `link-${randomUUID()}`;
    const first = await fileTask(granted.grant.id, key);
    withinLimit = false;
    const again = await fileTask(granted.grant.id, key);
    expect(again.status).toBe(200);
    expect(again.body.task.id).toBe(first.body.task.id);
  });

  test("a different key files another task", async () => {
    const { body: granted } = await grantA();
    const first = await fileTask(
      granted.grant.id,
      `link-${randomUUID()}`,
      "Keyed apart",
    );
    const second = await fileTask(
      granted.grant.id,
      `link-${randomUUID()}`,
      "Keyed apart",
    );
    expect(second.body.task.id).not.toBe(first.body.task.id);
    expect(await tasksTitled("Keyed apart")).toHaveLength(2);
  });

  test("no key files every time, as before", async () => {
    const { body: granted } = await grantA();
    await fileTask(granted.grant.id, undefined, "Unkeyed");
    await fileTask(granted.grant.id, undefined, "Unkeyed");
    expect(await tasksTitled("Unkeyed")).toHaveLength(2);
  });

  test("a key is scoped to its grant", async () => {
    const { body: grantedA } = await grantA();
    memberships.add(`${MEMBER_A}:${boardB.projectId}`);
    const grantedB = await call("POST", "/products/grants", {
      member: "member-a",
      body: {
        organizationId: ORG_B,
        projectId: boardB.projectId,
        columnId: boardB.columnId,
      },
    });
    expect(grantedB.status).toBe(200);

    const key = `link-${randomUUID()}`;
    const inA = await fileTask(grantedA.grant.id, key);
    const inB = await fileTask(grantedB.body.grant.id, key);
    expect(inB.status).toBe(200);
    expect(inB.body.task.id).not.toBe(inA.body.task.id);
    expect(inA.body.task.projectId).toBe(boardA.projectId);
    expect(inB.body.task.projectId).toBe(boardB.projectId);
  });

  test("concurrent requests with one key file one task", async () => {
    const { body: granted } = await grantA();
    const key = `link-${randomUUID()}`;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        fileTask(granted.grant.id, key, "Raced task"),
      ),
    );
    for (const result of results) expect(result.status).toBe(200);
    const ids = new Set(results.map((result) => result.body.task.id));
    expect(ids.size).toBe(1);

    expect(await tasksTitled("Raced task")).toHaveLength(1);
    expect(
      await dbPool
        .select()
        .from(productTaskRequest)
        .where(eq(productTaskRequest.idempotencyKey, key)),
    ).toHaveLength(1);
    expect(emitted.map((event) => event.type)).toEqual(["runa.task.created"]);
  });

  test("a malformed key is refused and files nothing", async () => {
    const { body: granted } = await grantA();
    for (const key of ["", "short", "has space in it", "x".repeat(129)]) {
      const result = await fileTask(granted.grant.id, key, "Badly keyed");
      expect(result.status).toBe(400);
      expect(result.body).toEqual({ error: "Invalid idempotency key" });
    }
    expect(await tasksTitled("Badly keyed")).toHaveLength(0);
  });

  test("revoking the grant removes its receipts", async () => {
    const { body: granted } = await grantA();
    const key = `link-${randomUUID()}`;
    await fileTask(granted.grant.id, key);
    await call("DELETE", `/products/grants/${granted.grant.id}`);
    expect(
      await dbPool
        .select()
        .from(productTaskRequest)
        .where(eq(productTaskRequest.idempotencyKey, key)),
    ).toHaveLength(0);
  });
});
