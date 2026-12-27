import { describe, expect, it } from "bun:test";

import { DrizzleQueryError } from "drizzle-orm";
import { createSchema, createYoga } from "graphql-yoga";

import useSafeQueryErrors from "lib/graphql/plugins/safeQueryErrors.plugin";

import type { GraphQLError } from "graphql";
import type { Plugin } from "graphql-yoga";

describe("useSafeQueryErrors", () => {
  it("restates an unexpected error before later plugins see it", async () => {
    const seen: GraphQLError[] = [];

    // Stands in for `useOpenTelemetry`, which records errors at this point
    const recorder: Plugin = {
      onExecute: () => ({
        onExecuteDone: ({ result }) => {
          if ("errors" in result) seen.push(...(result.errors ?? []));
        },
      }),
    };

    const yoga = createYoga({
      schema: createSchema({
        typeDefs: "type Query { key: String }",
        resolvers: {
          Query: {
            key: () => {
              throw new DrizzleQueryError(
                'insert into "webhook_endpoint" ("secret") values ($1)',
                ["whsec_private_signing_secret"],
                Object.assign(new Error("deadlock detected"), {
                  code: "40P01",
                }),
              );
            },
          },
        },
      }),
      logging: false,
      plugins: [useSafeQueryErrors(), recorder],
    });

    const response = await yoga.fetch("http://localhost/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "{ key }" }),
    });
    const body = await response.text();

    expect(seen.map((error) => error.message)).toEqual([
      expect.stringContaining("(cause=40P01)"),
    ]);
    expect(JSON.stringify(seen)).not.toContain("whsec_private_signing_secret");
    expect(seen.map((error) => error.stack).join()).not.toContain(
      "whsec_private_signing_secret",
    );
    expect(body).not.toContain("whsec_private_signing_secret");
  });
});
