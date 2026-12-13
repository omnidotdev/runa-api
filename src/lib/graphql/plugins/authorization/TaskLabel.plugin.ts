import { EXPORTABLE } from "graphile-export";
import { context, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import { checkPermission } from "lib/authz";

import type { InsertTaskLabel } from "lib/db/schema";
import type { PlanWrapperFn } from "postgraphile/utils";

/**
 * Validate create task label permissions via PDP.
 * Member permission on project required, and the caller is the task's author
 * or an editor of the project (a workspace admin or owner), the same rule as
 * editing the task. The label must be one of the task's project or a shared
 * label of the project's workspace.
 */
const validateCreatePermissions = (): PlanWrapperFn =>
  EXPORTABLE(
    (context, sideEffect, checkPermission): PlanWrapperFn =>
      (plan, _, fieldArgs) => {
        const $input = fieldArgs.getRaw(["input", "taskLabel"]);
        const $observer = context().get("observer");
        const $db = context().get("db");
        const $authzCache = context().get("authzCache");
        const $accessToken = context().get("accessToken");

        sideEffect(
          [$input, $observer, $db, $authzCache, $accessToken],
          async ([input, observer, db, authzCache, accessToken]) => {
            if (!observer) throw new Error("Unauthorized");
            if (!accessToken) throw new Error("Unauthorized");

            const { taskId, labelId } = input as InsertTaskLabel;

            // Get task to find project for AuthZ check
            const task = await db.query.tasks.findFirst({
              where: (table, { eq }) => eq(table.id, taskId),
              columns: { projectId: true, authorId: true },
              with: { project: { columns: { organizationId: true } } },
            });
            if (!task) throw new Error("Task not found");

            const allowed = await checkPermission(
              observer.identityProviderId,
              "project",
              task.projectId,
              "member",
              accessToken,
              authzCache,
            );
            if (!allowed) throw new Error("Unauthorized");

            // Labeling a task edits it: only its author, or an editor of the
            // project (a workspace admin or owner)
            if (task.authorId !== observer.id) {
              const isEditor = await checkPermission(
                observer.identityProviderId,
                "project",
                task.projectId,
                "editor",
                accessToken,
                authzCache,
              );
              if (!isEditor) throw new Error("Unauthorized");
            }

            // A label is scoped to one project or one workspace; only the
            // task's own project and workspace labels may be attached
            const label = await db.query.labels.findFirst({
              where: (table, { eq }) => eq(table.id, labelId),
              columns: { projectId: true, organizationId: true },
            });
            const inScope = label?.projectId
              ? label.projectId === task.projectId
              : label?.organizationId === task.project.organizationId;
            if (!label || !inScope) throw new Error("Label not found");
          },
        );

        return plan();
      },
    [context, sideEffect, checkPermission],
  );

/**
 * Validate delete task label permissions via PDP.
 * Member permission on project required, and the caller is the task's author
 * or an editor of the project (a workspace admin or owner).
 *
 * Note: TaskLabel uses composite key (taskId, labelId), so the input
 * has these fields at the root level, not nested under "rowId".
 */
const validateDeletePermissions = (): PlanWrapperFn =>
  EXPORTABLE(
    (context, sideEffect, checkPermission): PlanWrapperFn =>
      (plan, _, fieldArgs) => {
        // For composite key tables, taskId and labelId are at root level of input
        const $taskId = fieldArgs.getRaw(["input", "taskId"]);
        const $observer = context().get("observer");
        const $db = context().get("db");
        const $authzCache = context().get("authzCache");
        const $accessToken = context().get("accessToken");

        sideEffect(
          [$taskId, $observer, $db, $authzCache, $accessToken],
          async ([taskId, observer, db, authzCache, accessToken]) => {
            if (!observer) throw new Error("Unauthorized");
            if (!accessToken) throw new Error("Unauthorized");

            // Get task to find project for AuthZ check
            const task = await db.query.tasks.findFirst({
              where: (table, { eq }) => eq(table.id, taskId as string),
              columns: { projectId: true, authorId: true },
            });
            if (!task) throw new Error("Task not found");

            const allowed = await checkPermission(
              observer.identityProviderId,
              "project",
              task.projectId,
              "member",
              accessToken,
              authzCache,
            );
            if (!allowed) throw new Error("Unauthorized");

            // Unlabeling a task edits it: only its author, or an editor of the
            // project (a workspace admin or owner)
            if (task.authorId !== observer.id) {
              const isEditor = await checkPermission(
                observer.identityProviderId,
                "project",
                task.projectId,
                "editor",
                accessToken,
                authzCache,
              );
              if (!isEditor) throw new Error("Unauthorized");
            }
          },
        );

        return plan();
      },
    [context, sideEffect, checkPermission],
  );

/**
 * Authorization plugin for task labels.
 * Create/delete requires the task's author or admin+ role.
 */
const TaskLabelPlugin = wrapPlans({
  Mutation: {
    createTaskLabel: validateCreatePermissions(),
    deleteTaskLabel: validateDeletePermissions(),
  },
});

export default TaskLabelPlugin;
