import { EXPORTABLE } from "graphile-export";
import { constant, context, lambda, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import { checkPermission } from "lib/authz";
import { pgPool } from "lib/db/db";
import { isWithinLimit } from "lib/entitlements";
import { moveTask } from "lib/tasks/moveTask";
import { FEATURE_KEYS, billingBypassOrgIds } from "./constants";

import type { PgInsertSingleStep } from "@dataplan/pg";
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
 *   author or an editor of the project (a workspace admin or owner). A move
 *   to another project needs the same on the target project, which must be
 *   in the same workspace, and must name a column of the target project in
 *   the same patch; any new column must belong to the project the task ends
 *   up in. Such a patch may only move the task (project, column, and
 *   position), and the move runs whole in moveTask's one transaction: a fresh
 *   number in the target project, and no labels of the project the task left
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
      moveTask,
      pgPool,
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

        sideEffect(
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

              // Moving a task to another project (changing projectId) needs the
              // same right on the TARGET project, and only within the same
              // workspace (cross-org moves are rejected)
              const {
                projectId: targetProjectId,
                columnId: targetColumnId,
                columnIndex: targetColumnIndex,
              } = (patch as {
                projectId?: string;
                columnId?: string;
                columnIndex?: string | null;
              } | null) ?? {};
              if (targetProjectId && targetProjectId !== task.projectId) {
                // The task's column is per project, so a move must name the
                // target project's column in the same patch; otherwise the
                // task would keep a column of the project it left
                if (!targetColumnId) {
                  throw new Error(
                    "Moving a task to another project requires a column of that project",
                  );
                }

                // The move commits whole in its own transaction and the
                // update then only writes the same values again, so a patch
                // that also edits the task (or clears its position) is
                // refused before anything is written, never left half applied
                const editsBesideMove = Object.entries(
                  patch as Record<string, unknown>,
                ).some(
                  ([field, value]) =>
                    value !== undefined &&
                    (value === null ||
                      !["projectId", "columnId", "columnIndex"].includes(
                        field,
                      )),
                );
                if (editsBesideMove) {
                  throw new Error(
                    "Move a task to another project on its own, then edit it",
                  );
                }

                if (!(await canWriteTaskIn(targetProjectId))) {
                  throw new Error("Unauthorized");
                }

                const [sourceProject, targetProject] = await Promise.all([
                  db.query.projects.findFirst({
                    where: (table, { eq }) => eq(table.id, task.projectId),
                    columns: { organizationId: true },
                  }),
                  db.query.projects.findFirst({
                    where: (table, { eq }) => eq(table.id, targetProjectId),
                    columns: { organizationId: true },
                  }),
                ]);
                if (!targetProject) throw new Error("Project not found");
                if (
                  sourceProject?.organizationId !== targetProject.organizationId
                ) {
                  throw new Error(
                    "Cannot move a task to a different workspace",
                  );
                }
              }

              // A task's column must belong to the project the task ends up in
              if (targetColumnId) {
                const column = await db.query.columns.findFirst({
                  where: (table, { eq }) => eq(table.id, targetColumnId),
                  columns: { projectId: true },
                });
                if (column?.projectId !== (targetProjectId ?? task.projectId)) {
                  throw new Error("Column not found");
                }
              }

              // A project change is the same move as the moveTask mutation;
              // the update then writes the values the move already wrote
              if (
                targetProjectId &&
                targetColumnId &&
                targetProjectId !== task.projectId
              ) {
                await moveTask(pgPool, {
                  taskId: input as string,
                  targetProjectId,
                  targetColumnId,
                  targetColumnIndex: targetColumnIndex ?? undefined,
                });
              }
            }
          },
        );

        if (scope !== "create") return plan();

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
      moveTask,
      pgPool,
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
