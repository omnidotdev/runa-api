import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { inArray } from "drizzle-orm";

// A deleted workspace's product grants go with it, so no product files
// another task in a workspace that no longer exists
const TEST_SECRET = "idp-test-product-grants-secret";

const actualEnvConfig = await import("lib/config/env.config");
mock.module("lib/config/env.config", () => ({
  ...actualEnvConfig,
  IDP_WEBHOOK_SECRET: TEST_SECRET,
}));

const { dbPool } = await import("lib/db/db");
const { columns, productProjectGrant, projectColumns, projects, settings } =
  await import("lib/db/schema");
const { default: idpWebhook } = await import("./webhooks");

const ORG_A = `idp-test-product-grants-a-${randomUUID()}`;
const ORG_B = `idp-test-product-grants-b-${randomUUID()}`;

const deliver = (payload: Record<string, unknown>) => {
  const rawBody = JSON.stringify({
    ...payload,
    timestamp: "2026-12-16T00:00:00.000Z",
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

const grantIn = async (organizationId: string) => {
  const [status] = await dbPool
    .insert(projectColumns)
    .values({ title: "Planned", organizationId, index: "a0" })
    .returning();
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Fixes",
      prefix: "FIX",
      slug: `fixes-${randomUUID()}`,
      organizationId,
      projectColumnId: status!.id,
      columnIndex: "a0",
    })
    .returning();
  const [column] = await dbPool
    .insert(columns)
    .values({ title: "Todo", projectId: project!.id, index: "a0" })
    .returning();
  const [grant] = await dbPool
    .insert(productProjectGrant)
    .values({
      organizationId,
      projectId: project!.id,
      columnId: column!.id,
      product: "halcyon",
      grantedBy: randomUUID(),
    })
    .returning();
  return grant!.id;
};

let grantA: string;
let grantB: string;

beforeAll(async () => {
  grantA = await grantIn(ORG_A);
  grantB = await grantIn(ORG_B);
});

afterAll(async () => {
  const orgs = [ORG_A, ORG_B];
  await dbPool.delete(projects).where(inArray(projects.organizationId, orgs));
  await dbPool
    .delete(projectColumns)
    .where(inArray(projectColumns.organizationId, orgs));
  await dbPool.delete(settings).where(inArray(settings.organizationId, orgs));
});

describe("product grants on workspace deletion", () => {
  it("removes the deleted workspace's grants and no other's", async () => {
    const res = await deliver({
      eventType: "organization.deleted",
      organizationId: ORG_A,
      deletedAt: "2026-12-16T00:00:00.000Z",
    });

    expect(res.status).toBe(200);
    const remaining = await dbPool
      .select({ id: productProjectGrant.id })
      .from(productProjectGrant)
      .where(inArray(productProjectGrant.id, [grantA, grantB]));
    expect(remaining.map((row) => row.id)).toEqual([grantB]);
  });
});
