import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { createHmac } from "node:crypto";

import { inArray } from "drizzle-orm";

// API tokens act as their creator inside one workspace, so they must stop
// working the moment that creator leaves the workspace, the workspace is
// deleted, or the creator's account is deleted
const TEST_SECRET = "idp-test-token-revocation-secret";

const actualEnvConfig = await import("lib/config/env.config");
mock.module("lib/config/env.config", () => ({
  ...actualEnvConfig,
  IDP_WEBHOOK_SECRET: TEST_SECRET,
}));

const { dbPool } = await import("lib/db/db");
const { apiToken, settings } = await import("lib/db/schema");
const { createApiToken } = await import("lib/tokens/apiTokens");
const { default: idpWebhook } = await import("./webhooks");

const ORG_A = "idp-test-token-revocation-a";
const ORG_B = "idp-test-token-revocation-b";
const CREATOR = "11111111-1111-4111-8111-111111111111";
const OTHER_ADMIN = "22222222-2222-4222-8222-222222222222";

const deliver = (payload: Record<string, unknown>) => {
  const rawBody = JSON.stringify({
    ...payload,
    timestamp: "2026-12-13T00:00:00.000Z",
  });
  return idpWebhook.handle(
    new Request("http://localhost/webhooks/idp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-idp-signature": createHmac("sha256", TEST_SECRET)
          .update(rawBody)
          .digest("hex"),
      },
      body: rawBody,
    }),
  );
};

const issue = (organizationId: string, createdBy: string) =>
  createApiToken({
    organizationId,
    name: `${organizationId} by ${createdBy}`,
    scopes: ["task:read"],
    createdBy,
  }).then(({ token }) => token.id);

/** Token ids that are still live */
const liveTokens = async (ids: string[]) =>
  (await dbPool.select().from(apiToken).where(inArray(apiToken.id, ids)))
    .filter((row) => row.revokedAt === null)
    .map((row) => row.id)
    .sort();

const cleanup = async () => {
  await dbPool
    .delete(apiToken)
    .where(inArray(apiToken.organizationId, [ORG_A, ORG_B]));
  await dbPool
    .delete(settings)
    .where(inArray(settings.organizationId, [ORG_A, ORG_B]));
};

let creatorInA: string;
let otherAdminInA: string;
let creatorInB: string;

beforeEach(async () => {
  await cleanup();
  creatorInA = await issue(ORG_A, CREATOR);
  otherAdminInA = await issue(ORG_A, OTHER_ADMIN);
  creatorInB = await issue(ORG_B, CREATOR);
});

afterEach(cleanup);

const all = () => [creatorInA, otherAdminInA, creatorInB];

describe("API token revocation from identity events", () => {
  it("revokes the removed member's tokens in that workspace only", async () => {
    const res = await deliver({
      eventType: "member.removed",
      organizationId: ORG_A,
      userId: CREATOR,
    });

    expect(res.status).toBe(200);
    expect(await liveTokens(all())).toEqual([otherAdminInA, creatorInB].sort());
  });

  it("revokes every token of a deleted workspace", async () => {
    const res = await deliver({
      eventType: "organization.deleted",
      organizationId: ORG_A,
      deletedAt: "2026-12-13T00:00:00.000Z",
    });

    expect(res.status).toBe(200);
    expect(await liveTokens(all())).toEqual([creatorInB]);
  });

  it("revokes every token a deleted user created", async () => {
    const res = await deliver({
      eventType: "user.deleted",
      userId: CREATOR,
      deletedAt: "2026-12-13T00:00:00.000Z",
    });

    expect(res.status).toBe(200);
    expect(await liveTokens(all())).toEqual([otherAdminInA]);
  });
});
