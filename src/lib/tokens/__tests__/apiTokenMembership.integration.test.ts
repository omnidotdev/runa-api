/**
 * A token must not outlive its creator's access: even if a revocation webhook
 * is missed, a request bearing the token is only accepted while the creator is
 * still a member of the token's workspace (requires DATABASE_URL)
 */

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

import { eq } from "drizzle-orm";

/** Workspaces each creator currently belongs to, as Warden would answer */
const memberships = new Map<string, Set<string>>();

const actualAuthz = await import("lib/authz");
mock.module("lib/authz", () => ({
  ...actualAuthz,
  checkPermission: async (
    userId: string,
    resourceType: string,
    resourceId: string,
    permission: string,
  ) =>
    resourceType === "organization" &&
    permission === "member" &&
    (memberships.get(userId)?.has(resourceId) ?? false),
}));

const { dbPool } = await import("lib/db/db");
const { apiToken } = await import("lib/db/schema");
const { createApiToken, resolveActiveApiToken } = await import(
  "lib/tokens/apiTokens"
);

const ORG = "token-membership-org";
const CREATOR = "33333333-3333-4333-8333-333333333333";

const cleanup = () =>
  dbPool.delete(apiToken).where(eq(apiToken.organizationId, ORG));

beforeEach(async () => {
  await cleanup();
  memberships.clear();
});

afterAll(cleanup);

const issue = async () =>
  (
    await createApiToken({
      organizationId: ORG,
      name: "Integration",
      scopes: ["task:read"],
      createdBy: CREATOR,
    })
  ).secret;

describe("resolveActiveApiToken", () => {
  test("accepts a token whose creator is still a member", async () => {
    memberships.set(CREATOR, new Set([ORG]));
    const secret = await issue();

    const principal = await resolveActiveApiToken(secret);
    expect(principal?.organizationId).toBe(ORG);
  });

  test("refuses a live token once its creator has left the workspace", async () => {
    const secret = await issue();

    expect(await resolveActiveApiToken(secret)).toBeNull();
  });
});
