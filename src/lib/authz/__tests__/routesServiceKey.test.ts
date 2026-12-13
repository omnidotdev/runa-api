import { describe, expect, mock, test } from "bun:test";

// The tuple export and drift routes reveal which projects belong to which
// workspaces, so only the Warden service key may call them
const SERVICE_KEY = "test-service-key";

const actualEnvConfig = await import("lib/config/env.config");
mock.module("lib/config/env.config", () => ({
  ...actualEnvConfig,
  AUTHZ_SERVICE_KEY: SERVICE_KEY,
}));

mock.module("lib/authz/reconcile", () => ({
  buildExpectedTuples: async () => ({
    orgWorkspaceTuples: [],
    workspaceProjectTuples: [],
  }),
  computeDrift: () => ({ missing: [], orphaned: [] }),
  fetchAllTuplesFromPDP: async () => [],
  reconcileStructuralTuples: async () => ({}),
}));

const { default: authzRoutes, hasServiceKey } = await import(
  "lib/authz/routes"
);

const get = (path: string, key?: string) =>
  authzRoutes.handle(
    new Request(`http://localhost${path}`, {
      headers: key ? { "x-service-key": key } : {},
    }),
  );

describe("authz routes", () => {
  test("refuses a tuple export with no key", async () => {
    expect((await get("/authz/tuples")).status).toBe(401);
  });

  test("refuses a tuple export with a wrong key", async () => {
    expect((await get("/authz/tuples", "wrong")).status).toBe(401);
  });

  test("serves a tuple export to the service key", async () => {
    const response = await get("/authz/tuples", SERVICE_KEY);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { count: number }).count).toBe(0);
  });

  test("refuses a drift check with no key", async () => {
    expect((await get("/authz/drift")).status).toBe(401);
  });
});

describe("hasServiceKey", () => {
  test("refuses a missing or empty key", () => {
    expect(hasServiceKey(undefined)).toBe(false);
    expect(hasServiceKey("")).toBe(false);
  });

  test("accepts only the configured key", () => {
    expect(hasServiceKey(SERVICE_KEY)).toBe(true);
    expect(hasServiceKey(`${SERVICE_KEY}x`)).toBe(false);
  });
});
