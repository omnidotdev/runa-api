/**
 * Every route answers an unexpected failure with the same generic message, and
 * logs only the route's pattern and the error's name and code. The routes and
 * their queries are the real ones, made to fail at the database driver (no
 * database needed)
 */

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { createHash, createHmac, randomUUID } from "node:crypto";

const SERVICE_KEY = "test-service-key";
const PRODUCT_KEY = "test-product-key";
const WEBHOOK_SECRET = "test-webhook-secret";
const ORIGIN = "https://runa.test";
const DRIVER_MESSAGE = "terminating connection due to administrator command";
const PRIVATE_DETAIL = "private detail";

const actualEnvConfig = await import("lib/config/env.config");
const env = {
  ...actualEnvConfig,
  AUTHZ_API_URL: "https://warden.test",
  AUTHZ_SERVICE_KEY: SERVICE_KEY,
  BILLING_WEBHOOK_SECRET: WEBHOOK_SECRET,
  IDP_WEBHOOK_SECRET: WEBHOOK_SECRET,
  protectRoutes: false,
  accountExportServiceKey: () => SERVICE_KEY,
  productServiceKeysConfig: () =>
    JSON.stringify({
      halcyon: createHash("sha256").update(PRODUCT_KEY).digest("hex"),
    }),
};
mock.module("lib/config/env.config", () => env);

const actualAuthz = await import("lib/authz");
const failedSync = async () => ({ success: false, error: PRIVATE_DETAIL });
mock.module("lib/authz", () => ({
  ...actualAuthz,
  writeTuples: failedSync,
  deleteTuples: failedSync,
}));

// The identity provider refuses every token here, so callers read as signed out
const { createAccessTokenVerifier } = await import(
  "@omnidotdev/providers/graphql"
);
const refusingVerifier = createAccessTokenVerifier({
  authBaseUrl: "https://identity.test",
  mode: "log",
  logger: { info: () => {}, warn: () => {}, error: () => {} },
  fetch: (async () =>
    new Response(null, { status: 401 })) as unknown as typeof fetch,
});
const actualVerifiers = await import("lib/auth/verifiers");
mock.module("lib/auth/verifiers", () => ({
  ...actualVerifiers,
  getGatekeeperVerifiers: () => ({
    mode: "log",
    api: refusingVerifier,
    mcp: refusingVerifier,
  }),
}));

const { cors } = await import("@elysiajs/cors");
const { yoga } = await import("@elysiajs/graphql-yoga");
const { Elysia, redirect, t } = await import("elysia");
const { GraphQLError } = await import("graphql");
const { createSchema } = await import("graphql-yoga");
const { default: accountExportRoutes } = await import(
  "lib/accountExport/accountExportRoutes"
);
const { default: authzRoutes } = await import("lib/authz/routes");
const { default: calendarFeedRoutes } = await import("lib/calendar/feed.route");
const { pgPool } = await import("lib/db/db");
const { default: entitlementsWebhook } = await import(
  "lib/entitlements/webhooks"
);
const { default: errorHandler } = await import("lib/errors/errorHandler");
const { default: idpWebhook } = await import("lib/idp/webhooks");
const {
  attachmentDeleteRoutes,
  attachmentServeRoutes,
  attachmentUploadRoutes,
  projectAvatarRoutes,
  projectBackgroundRoutes,
} = await import("lib/media");
const { createRateLimit } = await import("lib/middleware/rateLimit");
const { default: productRoutes } = await import("lib/products");

/** Routes that fail, or answer on purpose, in ways of their own */
const probeRoutes = new Elysia({ prefix: "/probe" })
  .get("/upstream", () => {
    // Carries the upstream's status, which is not the caller's
    throw Object.assign(new Error(PRIVATE_DETAIL), {
      status: 401,
      type: "api_error",
      code: PRIVATE_DETAIL,
      statusCode: 401,
      requestId: "req_1",
    });
  })
  .get("/status-set", ({ set }) => {
    set.status = 403;
    throw new Error(PRIVATE_DETAIL);
  })
  .get("/not-an-error", () => {
    throw PRIVATE_DETAIL;
  })
  .get("/status", ({ status }) => {
    throw status(418, "Teapot");
  })
  .get("/redirect", () => redirect("/elsewhere"))
  .get("/thrown-redirect", () => {
    throw redirect("/elsewhere");
  })
  .post("/validated", () => "ok", { body: t.Object({ a: t.String() }) })
  .post("/image", () => "ok", {
    body: t.Object({ file: t.File({ type: "image/png" }) }),
  });

// Mounted as server.ts mounts them
const app = new Elysia()
  .use(errorHandler)
  .use(createRateLimit({ max: 1000, generator: () => "203.0.113.7" }))
  .use(cors({ origin: [ORIGIN] }))
  .use(authzRoutes)
  .use(entitlementsWebhook)
  .use(idpWebhook)
  .use(accountExportRoutes)
  .use(productRoutes)
  .use(calendarFeedRoutes)
  .use(attachmentUploadRoutes)
  .use(attachmentDeleteRoutes)
  .use(attachmentServeRoutes)
  .use(projectAvatarRoutes)
  .use(projectBackgroundRoutes)
  .use(
    yoga({
      schema: createSchema({
        typeDefs: "type Query { refused: String }",
        resolvers: {
          Query: {
            refused: () => {
              throw new GraphQLError("Not allowed");
            },
          },
        },
      }),
    }),
  )
  .use(probeRoutes);

const id = randomUUID();

const imageForm = (fields: Record<string, string>, name = "a.png") => {
  const type = name.endsWith(".png") ? "image/png" : "text/plain";
  const form = new FormData();
  form.append("file", new File([new Uint8Array([1])], name, { type }));
  for (const [field, value] of Object.entries(fields))
    form.append(field, value);
  return form;
};

const call = (
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) => {
  const isForm = body instanceof FormData;

  return app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        "x-service-key": SERVICE_KEY,
        authorization: `Bearer ${PRODUCT_KEY}`,
        ...(body !== undefined &&
          !isForm && { "content-type": "application/json" }),
        ...headers,
      },
      ...(body !== undefined && {
        body: isForm || typeof body === "string" ? body : JSON.stringify(body),
      }),
    }),
  );
};

const sign = (body: string) =>
  createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");

const GENERIC = { error: "An error occurred" };

let consoleError: ReturnType<typeof spyOn>;
let database: ReturnType<typeof spyOn>[] = [];

/** Fail every query at the driver, as a lost connection does */
const failQueries = () => {
  const lost = () =>
    Promise.reject(Object.assign(new Error(DRIVER_MESSAGE), { code: "57P01" }));
  database = [
    spyOn(pgPool, "query").mockImplementation(lost as never),
    spyOn(pgPool, "connect").mockImplementation(lost as never),
  ];
};

/** Answer every query with the same rows */
const answerQueries = (rows: unknown[][]) => {
  const query = spyOn(pgPool, "query").mockImplementation((async () => ({
    rows,
  })) as never);
  database = [query];
  return query;
};

/** The one log line's first line, its frames checked to be frames only */
const loggedSummary = () => {
  expect(consoleError).toHaveBeenCalledTimes(1);
  const [summary, ...frames] = String(consoleError.mock.calls[0]?.[0]).split(
    "\n",
  );
  for (const frame of frames) expect(frame).toMatch(/^\s+at \S/);

  return { summary, framed: frames.length > 0 };
};

beforeEach(() => {
  consoleError = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
  for (const spy of database) spy.mockRestore();
  database = [];
});

afterAll(() => {
  mock.restore();
});

describe("a database failure", () => {
  const cases: [string, string, string, (() => unknown)?][] = [
    ["GET", "/authz/tuples", "/authz/tuples"],
    ["GET", "/authz/drift", "/authz/drift"],
    ["POST", "/authz/reconcile", "/authz/reconcile", () => ({})],
    ["GET", "/calendar/feed/runa_cal_secret", "/calendar/feed/:token"],
    ["DELETE", `/products/grants/${id}`, "/products/grants/:grantId"],
    [
      "POST",
      `/products/grants/${id}/tasks`,
      "/products/grants/:grantId/tasks",
      () => ({ title: "Private title" }),
    ],
    [
      "POST",
      `/products/tasks/${id}/comments`,
      "/products/tasks/:taskId/comments",
      () => ({ body: "Private comment" }),
    ],
    [
      "POST",
      "/api/attachments/upload",
      "/api/attachments/upload",
      () => imageForm({ taskId: id }),
    ],
    ["DELETE", `/api/attachments/${id}`, "/api/attachments/:id"],
    [
      "POST",
      "/api/projects/avatar",
      "/api/projects/avatar",
      () => imageForm({ projectId: id }),
    ],
    [
      "POST",
      "/api/projects/background",
      "/api/projects/background",
      () => imageForm({ projectId: id }),
    ],
  ];

  test.each(cases)(
    "%s %s is a generic 500",
    async (method, path, route, body) => {
      failQueries();

      const response = await call(method, path, body?.());

      expect({ status: response.status, body: await response.text() }).toEqual({
        status: 500,
        body: JSON.stringify(GENERIC),
      });
      // Still readable by the app's origin
      expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);

      // The route's pattern and the error's name and code, never its message
      expect(loggedSummary()).toEqual({
        summary: `[Error] ${method} ${route}: Error (cause=57P01)`,
        framed: true,
      });
    },
  );
});

describe("any other unexpected error", () => {
  test.each([
    [
      "/probe/upstream",
      "Error (type=api_error, statusCode=401, requestId=req_1)",
      true,
    ],
    ["/probe/status-set", "Error", true],
    ["/probe/not-an-error", "unknown error", false],
  ])("%s is a generic 500", async (path, described, framed) => {
    const response = await call("GET", path);

    expect(response.status).toBe(500);
    expect(await response.text()).toBe(JSON.stringify(GENERIC));
    expect(loggedSummary()).toEqual({
      summary: `[Error] GET ${path}: ${described}`,
      framed,
    });
  });

  test.each([
    ["written", "Write failed for 2 tuple(s)", [[id, "org"]], []],
    [
      "deleted",
      "Delete failed for 1 tuple(s)",
      [],
      [{ user: "workspace:w1", relation: "workspace", object: "project:p1" }],
    ],
  ])(
    "a tuple that cannot be %s is reported without the reason",
    async (_, message, rows, tuples) => {
      answerQueries(rows);
      const pdp = spyOn(globalThis, "fetch").mockImplementation((async () =>
        Response.json({ tuples })) as never);

      try {
        const response = await call("POST", "/authz/reconcile", {
          deleteOrphans: true,
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          success: false,
          errors: [message],
        });
      } finally {
        pdp.mockRestore();
      }
    },
  );
});

describe("a tuple read Warden refuses", () => {
  test.each([401, 403, 503])(
    "is logged with its status, %d",
    async (status) => {
      answerQueries([]);
      const pdp = spyOn(globalThis, "fetch").mockImplementation(
        (async () => new Response(PRIVATE_DETAIL, { status })) as never,
      );

      try {
        const response = await call("GET", "/authz/drift");

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual(GENERIC);
        expect(loggedSummary().summary).toBe(
          `[Error] GET /authz/drift: Error (statusCode=${status})`,
        );
      } finally {
        pdp.mockRestore();
      }
    },
  );
});

describe("an id that is not a UUID", () => {
  const cases: [string, string, string, (() => FormData)?][] = [
    [
      "POST",
      "/api/attachments/upload",
      "Task not found",
      () => imageForm({ taskId: "nope" }),
    ],
    ["DELETE", "/api/attachments/nope", "Attachment not found"],
    [
      "POST",
      "/api/projects/avatar",
      "Project not found",
      () => imageForm({ projectId: "nope" }),
    ],
    [
      "POST",
      "/api/projects/background",
      "Project not found",
      () => imageForm({ projectId: "nope" }),
    ],
  ];

  test.each(cases)(
    "%s %s is a 404, without a query",
    async (method, path, error, body) => {
      failQueries();

      const response = await call(method, path, body?.());

      expect({ status: response.status, body: await response.text() }).toEqual({
        status: 404,
        body: JSON.stringify({ error }),
      });
      expect(consoleError).not.toHaveBeenCalled();
    },
  );

  test("an upload's comment id is a 404, without a query for it", async () => {
    // Answers the task's lookup: its project, workspace and author
    const query = answerQueries([[id, "org", id]]);

    const response = await call(
      "POST",
      "/api/attachments/upload",
      imageForm({ taskId: id, postId: "nope" }),
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Comment not found" });
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe("intended answers are unchanged", () => {
  const cases: [
    number,
    string,
    string,
    string,
    (() => unknown)?,
    Record<string, string>?,
  ][] = [
    [
      401,
      '{"error":"Invalid or missing service key"}',
      "GET",
      "/authz/tuples",
      undefined,
      { "x-service-key": "wrong" },
    ],
    [404, "Not found", "GET", "/calendar/feed/runa_cal_unknown"],
    [
      404,
      '{"error":"Attachment not found"}',
      "DELETE",
      `/api/attachments/${id}`,
    ],
    [
      404,
      '{"error":"Task not found"}',
      "POST",
      "/api/attachments/upload",
      () => imageForm({ taskId: id }),
    ],
    [
      415,
      '{"error":"Avatar must be an image"}',
      "POST",
      "/api/projects/avatar",
      () => imageForm({ projectId: id }, "a.txt"),
    ],
    [
      401,
      '{"error":"Unauthorized"}',
      "DELETE",
      `/products/grants/${id}`,
      undefined,
      { authorization: "Bearer wrong" },
    ],
    [
      400,
      '{"error":"Invalid user or workspace id"}',
      "GET",
      "/account-export/nope",
      undefined,
      { authorization: `Bearer ${SERVICE_KEY}` },
    ],
    [418, "Teapot", "GET", "/probe/status"],
    [400, "Bad Request", "POST", "/probe/validated", () => "{"],
    [404, "NOT_FOUND", "GET", "/no-such-route"],
  ];

  test.each(cases)(
    "%d %s from %s %s",
    async (status, text, method, path, body, headers) => {
      answerQueries([]);

      const response = await call(method, path, body?.(), headers);

      expect({ status: response.status, body: await response.text() }).toEqual({
        status,
        body: text,
      });
      expect(consoleError).not.toHaveBeenCalled();
    },
  );

  test.each(["/probe/redirect", "/probe/thrown-redirect"])(
    "%s still redirects",
    async (path) => {
      const response = await call("GET", path);

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe("/elsewhere");
    },
  );

  test("a body that does not match is still a 422 naming the problem", async () => {
    const response = await call("POST", "/probe/validated", {});

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      type: "validation",
      on: "body",
    });
  });

  test("a file whose content is not its type is still a 422", async () => {
    const form = new FormData();
    form.append("file", new File(["text"], "a.png", { type: "image/png" }));

    const response = await call("POST", "/probe/image", form);

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      type: "validation",
      on: "body",
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  test("a GraphQL error is still answered by GraphQL", async () => {
    const response = await call("POST", "/graphql", { query: "{ refused }" });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { refused: null },
      errors: [{ message: "Not allowed" }],
    });
  });
});

describe("webhook statuses are unchanged", () => {
  test.each([
    ["/webhooks/idp", "x-idp-signature", "IDP_WEBHOOK_SECRET"],
    ["/webhooks/entitlements", "x-billing-signature", "BILLING_WEBHOOK_SECRET"],
  ])("%s", async (path, header, secret) => {
    const deliver = async (body: string, signature?: string) => {
      const headers = signature ? { [header]: signature } : undefined;
      return (await call("POST", path, body, headers)).status;
    };

    expect(await deliver("{}")).toBe(401);
    expect(await deliver("{}", sign("other"))).toBe(401);
    expect(await deliver("{", sign("{"))).toBe(400);
    expect(await deliver("{}", sign("{}"))).toBe(200);

    mock.module("lib/config/env.config", () => ({
      ...env,
      [secret]: undefined,
    }));
    try {
      expect(await deliver("{}", sign("{}"))).toBe(503);
    } finally {
      mock.module("lib/config/env.config", () => env);
    }
  });

  test("a delivery that fails while handled keeps its own 500", async () => {
    failQueries();
    const body = JSON.stringify({ eventType: "user.deleted", userId: id });

    const response = await call("POST", "/webhooks/idp", body, {
      "x-idp-signature": sign(body),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal Server Error" });
  });
});
