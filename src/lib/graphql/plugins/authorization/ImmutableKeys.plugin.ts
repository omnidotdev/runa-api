/**
 * Immutable Keys Plugin
 *
 * Drops every primary-key and foreign-key column from PostGraphile's `*Patch`
 * inputs, on every table, so no `update*` mutation can rewrite a row's own id,
 * its parent (`task_id`, `post_id`, ...), or its author or owner (`author_id`,
 * `user_id`).
 *
 * Why: the update checks authorize a patch against the row where it is now and
 * against the caller's own access. A writable owner column let any member who
 * may edit a comment or a reaction reattribute it to someone else, and let a
 * caller move their own preference rows onto another user or project. A row's
 * id, parents, and owner are fixed at creation, where the create checks look
 * at them.
 *
 * The rule is derived from the introspected constraints rather than a list of
 * tables, so a new table or foreign key is covered without touching this file.
 * The references the app legitimately edits are whitelisted in
 * `MUTABLE_REFERENCES`, and each one's plugin checks the new value stays inside
 * the row's own tenant.
 *
 * Runs in the behavior `override` phase after PgBasicsPlugin (which applies
 * smart tags), so no smart tag can re-enable an update on a key column.
 */

import type { PgCodecWithAttributes } from "@dataplan/pg";

/**
 * Foreign-key columns that stay writable through updates, as `table.column` in
 * database names. Anything listed here must be checked for cross-tenant values
 */
const MUTABLE_REFERENCES: ReadonlySet<string> = new Set([
  // Moving a task between columns of its project (and, for older clients,
  // between projects of its workspace). TaskPlugin checks the column belongs
  // to the project the task ends up in, and the project to the same workspace
  "task.column_id",
  "task.project_id",
  // Moving a project between the workspace's status columns. ProjectPlugin
  // checks the status column belongs to the project's own workspace
  "project.project_column_id",
]);

/** Primary-key and foreign-key column names of a table codec */
const keyAttributesFor = (
  build: GraphileBuild.Build,
  codec: PgCodecWithAttributes,
): Set<string> => {
  const keys = new Set<string>();
  const { pgRegistry } = build.input;

  for (const resource of Object.values(pgRegistry.pgResources)) {
    if (resource.codec !== codec || resource.parameters) continue;
    for (const unique of resource.uniques) {
      if (unique.isPrimary) {
        for (const attribute of unique.attributes) keys.add(attribute);
      }
    }
  }

  const relations = pgRegistry.pgRelations[codec.name] ?? {};
  for (const relation of Object.values(relations)) {
    // Forward relations hold the foreign key on this table; backward ones
    // (`isReferencee`) are other tables pointing here
    if (relation.isReferencee) continue;
    for (const attribute of relation.localAttributes) keys.add(attribute);
  }

  return keys;
};

const ImmutableKeysPlugin: GraphileConfig.Plugin = {
  name: "ImmutableKeysPlugin",
  description:
    "Removes primary and foreign keys from update inputs so rows cannot be reattributed or moved",
  version: "1.0.0",
  schema: {
    entityBehavior: {
      pgCodecAttribute: {
        override: {
          provides: ["ImmutableKeys"],
          after: ["PgBasicsPlugin"],
          callback(behavior, [codec, attributeName], build) {
            const tableName = codec.extensions?.pg?.name ?? codec.name;
            if (MUTABLE_REFERENCES.has(`${tableName}.${attributeName}`)) {
              return behavior;
            }
            if (!keyAttributesFor(build, codec).has(attributeName)) {
              return behavior;
            }
            return [behavior, "-attribute:update"];
          },
        },
      },
    },
  },
};

export default ImmutableKeysPlugin;
