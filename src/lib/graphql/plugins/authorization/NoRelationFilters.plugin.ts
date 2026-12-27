import type { PgCodecRelation } from "postgraphile/@dataplan/pg";

declare global {
  namespace GraphileBuild {
    interface BehaviorStrings {
      // Registered by the aggregates preset, whose entry module does not
      // declare it
      "manyRelation:aggregates:orderBy": true;
    }
  }
}

/** Whether a relation's smart tags explicitly re-allow filtering through it */
const isWhitelisted = (relation: PgCodecRelation): boolean => {
  const behavior: unknown = relation.extensions?.tags?.behavior;
  const entries = Array.isArray(behavior) ? behavior : [behavior];

  return entries.some(
    (entry) =>
      typeof entry === "string" && entry.split(/\s+/).includes("+filterBy"),
  );
};

/**
 * Turn off filtering and ordering by relations (`filter: { authoredTasks: {
 * ... } }`, `orderBy: AUTHORED_TASKS_COUNT_DESC`). Both run their own
 * subquery over the related table that the read scope (`selectAuth`) never
 * sees, so from a row the caller can read they would test rows the caller
 * cannot, such as a public board's author's tasks in a private project. This
 * release of the connection filter plugin ignores its
 * `connectionFilterRelations` option, so the behavior is removed here.
 * Filters on a row's own columns are unaffected.
 *
 * A relation whose target is visible whenever its source is (a task's
 * project, a task's assignees) can be re-allowed for filtering with an
 * explicit `+filterBy` `forwardBehavior` or `backwardBehavior` smart tag on
 * its foreign key; see `SmartTag.plugin.ts`
 */
const NoRelationFiltersPlugin: GraphileConfig.Plugin = {
  name: "NoRelationFiltersPlugin",
  version: "1.0.0",
  schema: {
    entityBehavior: {
      pgCodecRelation: {
        // An override applies after every inferred behavior, including the
        // `filterBy` the connection filter plugin adds to each relation and
        // the aggregate ordering the aggregates preset adds
        override: {
          provides: ["NoRelationFiltersPlugin"],
          callback: (behavior, relation) =>
            isWhitelisted(relation)
              ? [behavior, "-manyRelation:aggregates:orderBy"]
              : [behavior, "-manyRelation:aggregates:orderBy", "-filterBy"],
        },
      },
    },
  },
};

export default NoRelationFiltersPlugin;
