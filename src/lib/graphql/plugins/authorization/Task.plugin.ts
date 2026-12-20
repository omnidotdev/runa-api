import { EXPORTABLE } from "graphile-export";
import { constant, context, lambda, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import { checkPermission } from "lib/authz";
import { isWithinLimit } from "lib/entitlements";
import { FEATURE_KEYS, billingBypassOrgIds } from "./constants";

import type {
  PgDeleteSingleStep,
  PgInsertSingleStep,
  PgUpdateSingleStep,
} from "@dataplan/pg";
import type { InsertTask } from "lib/db/schema";
import type { ObjectStep } from "postgraphile/grafast";
import type { PlanWrapperFn } from "postgraphile/utils";
import type { MutationScope } from "./types";

/**
 * Validate task permissions via PDP.
 *
 * - Create: Member permission on project required (with tier limits); the
 *   column must belong to the task's project, and the author is the caller
 *   (stamped when the input names none)
 * - Update: Member permission on project required, and the caller is the
 *   author or an editor of the project (a workspace admin or owner). A new
 *   column must belong to the task's project. An update never moves a task to
 *   another project or renumbers it (`projectId` and `number` are not in
 *   TaskPatch); the moveTask mutation does both
 * - Delete: Member permission on project required, and the caller is the
 *   author or an editor of the project (a workspace admin or owner)
 *
 * Note: Member tuples are synced to PDP by IDP (Gatekeeper), so we rely
 * entirely on PDP checks. No local member table fallback.
 */
const validatePermissions = (propName: string, scope: MutationScope) =>
  EXPORTABLE(
    (
      constant,
      context,
      lambda,
      sideEffect,
      checkPermission,
      isWithinLimit,
      FEATURE_KEYS,
      billingBypassOrgIds,
      propName,
      scope,
    ): PlanWrapperFn =>
      (plan, _, fieldArgs) => {
        const $input = fieldArgs.getRaw(["input", propName]);
        // Only updateTask carries a `patch`; reading it for other mutations
        // would throw (getRaw on a missing input field), so gate on scope
        const $patch =
          scope === "update"
            ? fieldArgs.getRaw(["input", "patch"])
            : constant(null);
        const $observer = context().get("observer");
        const $db = context().get("db");
        const $withPgClient = context().get("withPgClient");
        const $authzCache = context().get("authzCache");
        const $accessToken = context().get("accessToken");

        // Resolves to the task's project as the checks read it (update and
        // delete), so the write can require the task is still there
        const $checkedProjectId = sideEffect(
          [
            $input,
            $patch,
            $observer,
            $db,
            $withPgClient,
            $authzCache,
            $accessToken,
          ],
          async ([
            input,
            patch,
            observer,
            db,
            withPgClient,
            authzCache,
            accessToken,
          ]) => {
            if (!observer) throw new Error("Unauthorized");
            if (!accessToken) throw new Error("Unauthorized");

            if (scope === "create") {
              const { projectId, columnId, authorId } = input as InsertTask;

              // A task is authored by its creator, never on someone's behalf
              if (authorId !== undefined && authorId !== observer.id) {
                throw new Error("Unauthorized");
              }

              const allowed = await checkPermission(
                observer.identityProviderId,
                "project",
                projectId,
                "member",
                accessToken,
                authzCache,
              );
              if (!allowed) throw new Error("Unauthorized");

              // Get project for tier limit check
              const project = await db.query.projects.findFirst({
                where: (table, { eq }) => eq(table.id, projectId),
              });
              if (!project) throw new Error("Project not found");

              // The column must be one of the task's own project, so a task
              // never sits in another project's (or workspace's) column
              const column = await db.query.columns.findFirst({
                where: (table, { eq }) => eq(table.id, columnId),
                columns: { projectId: true },
              });
              if (column?.projectId !== projectId) {
                throw new Error("Column not found");
              }

              const totalTasks = await withPgClient(null, async (client) => {
                const result = await client.query({
                  text: `SELECT count(*)::int as total FROM task
                         INNER JOIN project ON task.project_id = project.id
                         WHERE project.organization_id = $1`,
                  values: [project.organizationId],
                });
                return (
                  (result.rows[0] as { total: number } | undefined)?.total ?? 0
                );
              });

              const withinLimit = await isWithinLimit(
                { organizationId: project.organizationId },
                FEATURE_KEYS.MAX_TASKS,
                totalTasks,
                billingBypassOrgIds,
              );
              if (!withinLimit)
                throw new Error("Maximum number of tasks reached");
            } else {
              // Get task to find associated project for permission check
              const task = await db.query.tasks.findFirst({
                where: (table, { eq }) => eq(table.id, input),
                columns: { projectId: true, authorId: true },
              });
              if (!task) throw new Error("Task not found");

              // Only the author edits, moves, or deletes their own task; anyone
              // else must be an editor of the project (a workspace admin or
              // owner). The member check comes first, so an author who has
              // left the workspace can no longer touch their old tasks
              const isAuthor = task.authorId === observer.id;

              const canWriteTaskIn = async (projectId: string) =>
                (await checkPermission(
                  observer.identityProviderId,
                  "project",
                  projectId,
                  "member",
                  accessToken,
                  authzCache,
                )) &&
                (isAuthor ||
                  (await checkPermission(
                    observer.identityProviderId,
                    "project",
                    projectId,
                    "editor",
                    accessToken,
                    authzCache,
                  )));

              if (!(await canWriteTaskIn(task.projectId))) {
                throw new Error("Unauthorized");
              }

              // A task never changes project through an update (`projectId`
              // is not in TaskPatch; moveTask does that), so a new column
              // must be one of the task's own project
              const { columnId: targetColumnId } =
                (patch as { columnId?: string } | null) ?? {};
              if (targetColumnId) {
                const column = await db.query.columns.findFirst({
                  where: (table, { eq }) => eq(table.id, targetColumnId),
                  columns: { projectId: true },
                });
                if (column?.projectId !== task.projectId) {
                  throw new Error("Column not found");
                }
              }

              return task.projectId;
            }

            return null;
          },
        );

        if (scope !== "create") {
          // The checks above read the task's project in their own query, and
          // a moveTask can commit before the write runs. The write locks the
          // task row inside its own transaction and goes ahead only while the
          // task is still in the project the checks read, so it never applies
          // checks made against a project the task has left
          const $result = plan();
          const $write = (
            $result as ObjectStep<{
              result: PgUpdateSingleStep | PgDeleteSingleStep;
            }>
          ).getStepForKey("result");
          $write.wrap(
            [$input, $checkedProjectId],
            [],
            async (run, pgClient, [taskId, checkedProjectId]) => {
              const { rows } = await pgClient.query<{ project_id: string }>({
                text: "SELECT project_id FROM task WHERE id = $1 FOR UPDATE",
                values: [taskId],
              });
              if (rows[0] && rows[0].project_id !== checkedProjectId) {
                throw new Error(
                  "The task was moved by someone else; try again",
                );
              }

              return run(pgClient);
            },
          );

          return $result;
        }

        // Stamp the caller as author when the input names none (a named author
        // was checked above to be the caller and is applied from the input).
        // The step is planned first because the insert may not depend on a
        // step created after it
        const $author = lambda([$input, $observer], ([input, observer]) =>
          (input as InsertTask | null)?.authorId === undefined
            ? (observer?.id ?? null)
            : undefined,
        );
        const $result = plan();
        ($result as ObjectStep<{ result: PgInsertSingleStep }>)
          .getStepForKey("result")
          .set("author_id", $author);

        return $result;
      },
    [
      constant,
      context,
      lambda,
      sideEffect,
      checkPermission,
      isWithinLimit,
      FEATURE_KEYS,
      billingBypassOrgIds,
      propName,
      scope,
    ],
  );

/**
 * Authorization plugin for tasks.
 *
 * Any member can create tasks. Update/delete requires author or admin+ role.
 * Enforces tier-based task limits.
 */
const TaskPlugin = wrapPlans({
  Mutation: {
    createTask: validatePermissions("task", "create"),
    updateTask: validatePermissions("rowId", "update"),
    deleteTask: validatePermissions("rowId", "delete"),
  },
});

export default TaskPlugin;
