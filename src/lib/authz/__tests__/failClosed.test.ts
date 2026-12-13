import { describe, expect, mock, test } from "bun:test";

// Production with no authorization service configured: every check must be
// denied rather than silently allowed
const actualEnvConfig = await import("lib/config/env.config");
mock.module("lib/config/env.config", () => ({
  ...actualEnvConfig,
  AUTHZ_API_URL: undefined,
  NODE_ENV: "production",
  isProdEnv: true,
}));

const { checkPermission, checkPermissionsBatch } = await import("lib/authz");

describe("authorization unset in production", () => {
  test("denies a permission check", async () => {
    expect(
      await checkPermission(
        "idp-user",
        "project",
        "00000000-0000-0000-0000-000000000000",
        "admin",
        "token",
      ),
    ).toBe(false);
  });

  test("denies every check in a batch", async () => {
    const results = await checkPermissionsBatch([
      {
        userId: "idp-user",
        resourceType: "organization",
        resourceId: "org-a",
        permission: "member",
      },
    ]);

    expect(results.map((result) => result.allowed)).toEqual([false]);
  });
});
