import { afterAll, afterEach, expect, mock, spyOn, test } from "bun:test";

import { DrizzleQueryError } from "drizzle-orm";

const PRIVATE = "private@example.com";

const failure = () => {
  throw new DrizzleQueryError(
    "insert into queue values ($1)",
    [PRIVATE],
    Object.assign(new Error(PRIVATE), { code: "57P01" }),
  );
};

mock.module("lib/db/db", () => ({
  dbPool: { insert: failure, select: failure },
  pgPool: { end: async () => {} },
}));

const { enqueueAssignmentDigest } = await import(
  "lib/notifications/digestQueue"
);
const { enqueueWebhookDelivery } = await import("lib/webhooks/delivery");

afterEach(() => {
  mock.restore();
});

afterAll(() => {
  mock.restore();
});

/** What is logged while `run` fails */
const logOf = async (run: () => Promise<void>) => {
  const consoleError = spyOn(console, "error").mockImplementation(() => {});
  await run();

  return consoleError.mock.calls.flat().map(String).join(" ");
};

test("a digest line that cannot be queued is logged without its data", async () => {
  const log = await logOf(() =>
    enqueueAssignmentDigest(
      "user-1",
      { to: PRIVATE } as Parameters<typeof enqueueAssignmentDigest>[1],
      "org-1",
    ),
  );

  expect(log).toStartWith("[Digest Queue] Failed to enqueue: ");
  expect(log).toEndWith("(cause=57P01)");
  expect(log).not.toContain(PRIVATE);
});

test("a webhook delivery that cannot be queued is logged without its data", async () => {
  const log = await logOf(() =>
    enqueueWebhookDelivery({
      type: "task.created",
      organizationId: "org-1",
    } as Parameters<typeof enqueueWebhookDelivery>[0]),
  );

  expect(log).toStartWith("[Webhooks] Failed to enqueue delivery: ");
  expect(log).toEndWith("(cause=57P01)");
  expect(log).not.toContain(PRIVATE);
});
