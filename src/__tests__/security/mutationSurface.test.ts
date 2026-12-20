/**
 * Guards the GraphQL write surface the server actually runs: the committed
 * executable schema and its SDL. Every authorization check is a plan wrapper
 * keyed by mutation name, so a generated mutation that no wrapper names runs
 * with no check at all, and a patch field that rewrites a tenant or parent key
 * moves a row past checks that only look at where it is now. These read the
 * generated files, so they need no database
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { buildSchema, isInputObjectType } from "graphql";

const generatedDir = join(import.meta.dir, "../../generated/graphql");

const executableSource = readFileSync(
  join(generatedDir, "schema.executable.ts"),
  "utf8",
);

const schema = buildSchema(
  readFileSync(join(generatedDir, "schema.graphql"), "utf8"),
);

/** Generated CRUD mutations, mapped to whether a plan wrapper surrounds them */
const generatedMutationPlans = (): Map<string, boolean> => {
  const plans = new Map<string, boolean>();
  const pattern =
    /\n {6}((?:create|update|delete)[A-Za-z]+): \{\n {8}plan\(([^)]*)\)/g;
  for (const match of executableSource.matchAll(pattern)) {
    const [, name, params] = match;
    // a wrapped plan is emitted as `plan(...planParams)`, a bare one as
    // `plan(_, args)` or `plan(_$root, args)`
    plans.set(name!, params!.startsWith("...planParams"));
  }
  return plans;
};

const mutationFields = () =>
  Object.keys(schema.getMutationType()?.getFields() ?? {});

const patchFields = (typeName: string): string[] => {
  const type = schema.getType(typeName);
  if (!type || !isInputObjectType(type)) {
    throw new Error(`${typeName} is not an input type in the schema`);
  }
  return Object.keys(type.getFields());
};

describe("generated mutation surface", () => {
  test("finds the generated mutation plans", () => {
    // sanity check so a format change in the export cannot pass vacuously
    expect(generatedMutationPlans().size).toBeGreaterThan(20);
  });

  test("every generated create, update and delete mutation is wrapped by an authorization check", () => {
    const unwrapped = [...generatedMutationPlans()]
      .filter(([, wrapped]) => !wrapped)
      .map(([name]) => name);

    expect(unwrapped).toEqual([]);
  });

  test("no mutation addresses a row by its global node id", () => {
    // node id variants (`updateProjectById`, `deleteTaskById`, ...) are
    // separate fields that the name-keyed authorization wrappers never cover
    expect(mutationFields().filter((name) => name.endsWith("ById"))).toEqual(
      [],
    );
  });
});

describe("tenant and parent keys are not patchable", () => {
  const cases: [patchType: string, keys: string[]][] = [
    ["ProjectPatch", ["organizationId"]],
    ["ColumnPatch", ["projectId"]],
    ["ProjectLinkPatch", ["projectId"]],
    ["PostPatch", ["taskId"]],
    ["EmojiPatch", ["postId"]],
    ["LabelPatch", ["projectId", "organizationId"]],
    ["ProjectColumnPatch", ["organizationId"]],
  ];

  for (const [patchType, keys] of cases) {
    test(`${patchType} omits ${keys.join(", ")}`, () => {
      const fields = patchFields(patchType);
      for (const key of keys) expect(fields).not.toContain(key);
    });
  }

  test("no patch rewrites a row's primary key", () => {
    const patchTypes = Object.keys(schema.getTypeMap()).filter((name) =>
      name.endsWith("Patch"),
    );
    // sanity check so a naming change cannot pass vacuously
    expect(patchTypes.length).toBeGreaterThan(10);
    expect(
      patchTypes.filter((name) => patchFields(name).includes("rowId")),
    ).toEqual([]);
  });

  const owners: [patchType: string, keys: string[]][] = [
    ["TaskPatch", ["authorId"]],
    ["PostPatch", ["authorId"]],
    ["EmojiPatch", ["userId"]],
    ["UserPreferencePatch", ["userId", "projectId"]],
    ["NotificationPreferencePatch", ["userId"]],
    ["UserPatch", ["identityProviderId"]],
  ];

  for (const [patchType, keys] of owners) {
    test(`${patchType} omits the owner fields ${keys.join(", ")}`, () => {
      const fields = patchFields(patchType);
      for (const key of keys) expect(fields).not.toContain(key);
    });
  }

  test("the references the app edits stay patchable", () => {
    // each is checked by its plugin to stay inside the row's own tenant
    expect(patchFields("TaskPatch")).toContain("columnId");
    expect(patchFields("ProjectPatch")).toContain("projectColumnId");
  });

  test("a task changes project and number only through moveTask", () => {
    expect(patchFields("TaskPatch")).not.toContain("projectId");
    expect(patchFields("TaskPatch")).not.toContain("number");
  });

  test("a settings patch only changes the view mode", () => {
    const fields = patchFields("SettingPatch");
    for (const key of [
      "organizationId",
      "billingAccountId",
      "subscriptionId",
      "deletedAt",
      "deletionReason",
    ]) {
      expect(fields).not.toContain(key);
    }
    expect(fields).toContain("viewMode");
  });
});
