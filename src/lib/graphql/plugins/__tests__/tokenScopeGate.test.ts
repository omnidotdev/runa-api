/**
 * Pure unit tests for the token scope-gate logic: extracting an operation's
 * root fields and deciding the first field a token's scopes do not permit.
 */

import { describe, expect, test } from "bun:test";

import { parse } from "graphql";

import tokenScopeGatePlugin, {
  UNCHECKABLE_ROOT,
  firstDeniedField,
  operationRootFields,
} from "lib/graphql/plugins/tokenScopeGate.plugin";

describe("operationRootFields", () => {
  test("returns the selected root fields of the (named) operation", () => {
    const doc = parse(`
      query Board { tasks { nodes { rowId } } projects { nodes { rowId } } }
    `);
    expect(operationRootFields(doc, "Board")).toEqual(["tasks", "projects"]);
  });

  test("falls back to the first operation when no name is given", () => {
    const doc = parse("mutation { createTask(input: {}) { task { rowId } } }");
    expect(operationRootFields(doc)).toEqual(["createTask"]);
  });

  test("reads the operation picked by operationName, not the first", () => {
    const doc = parse(`
      query Decoy { tasks { nodes { rowId } } }
      mutation Real { createApiToken(input: {}) { token } }
    `);
    expect(operationRootFields(doc, "Real")).toEqual(["createApiToken"]);
  });

  test("refuses a document whose operation cannot be picked", () => {
    const doc = parse(`
      query A { tasks { nodes { rowId } } }
      query B { projects { nodes { rowId } } }
    `);
    expect(operationRootFields(doc)).toEqual([UNCHECKABLE_ROOT]);
  });

  test("an inline fragment at the root is refused, not dropped", () => {
    const doc = parse(`
      mutation { tasks { nodes { rowId } } ... on Mutation { createApiToken(input: {}) { token } } }
    `);
    expect(operationRootFields(doc)).toEqual(["tasks", UNCHECKABLE_ROOT]);
  });

  test("a fragment spread at the root is refused, not dropped", () => {
    const doc = parse(`
      mutation { ...F }
      fragment F on Mutation { createApiToken(input: {}) { token } }
    `);
    expect(operationRootFields(doc)).toEqual([UNCHECKABLE_ROOT]);
  });
});

describe("tokenScopeGatePlugin", () => {
  /** Run the gate's onExecute for a token holding every task scope */
  const gate = (query: string, operationName?: string) => () =>
    (
      tokenScopeGatePlugin.onExecute as unknown as (payload: {
        args: unknown;
      }) => void
    )({
      args: {
        document: parse(query),
        operationName,
        contextValue: {
          apiTokenPrincipal: { scopes: ["task:read", "task:write"] },
        },
      },
    });

  const CREATE_TOKEN = "createApiToken(input: {}) { token }";

  test("refuses a mutation wrapped in an inline fragment", () => {
    expect(gate(`mutation { ... on Mutation { ${CREATE_TOKEN} } }`)).toThrow(
      "not permitted",
    );
  });

  test("refuses a mutation in a fragment spread", () => {
    expect(
      gate(`mutation { ...F } fragment F on Mutation { ${CREATE_TOKEN} }`),
    ).toThrow("not permitted");
  });

  test("refuses a mutation picked by operationName behind a permitted query", () => {
    expect(
      gate(
        `query Decoy { tasks { nodes { rowId } } } mutation Real { ${CREATE_TOKEN} }`,
        "Real",
      ),
    ).toThrow("not permitted");
  });

  test("allows a permitted query picked by operationName", () => {
    expect(
      gate(
        `mutation Real { ${CREATE_TOKEN} } query Read { tasks { nodes { rowId } } }`,
        "Read",
      ),
    ).not.toThrow();
  });
});

describe("firstDeniedField", () => {
  test("allows when every root field is within the granted scopes", () => {
    expect(
      firstDeniedField(["tasks", "createTask"], ["task:read", "task:write"]),
    ).toBeNull();
  });

  test("denies the first field outside the granted scopes", () => {
    expect(firstDeniedField(["tasks", "createTask"], ["task:read"])).toBe(
      "createTask",
    );
  });

  test("denies an unmapped operation even with every scope", () => {
    expect(
      firstDeniedField(
        ["createApiToken"],
        ["task:read", "task:write", "project:write", "webhook:manage"],
      ),
    ).toBe("createApiToken");
  });

  test("always allows introspection meta-fields", () => {
    expect(firstDeniedField(["__schema", "__typename"], [])).toBeNull();
  });
});
