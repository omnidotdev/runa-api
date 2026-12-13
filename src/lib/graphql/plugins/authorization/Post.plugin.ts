import { EXPORTABLE } from "graphile-export";
import { context, lambda, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import { checkPermission } from "lib/authz";

import type { PgInsertSingleStep } from "@dataplan/pg";
import type { InsertPost } from "lib/db/schema";
import type { ObjectStep } from "postgraphile/grafast";
import type { PlanWrapperFn } from "postgraphile/utils";
import type { MutationScope } from "./types";

/**
 * Validate post (comment) permissions via PDP.
 *
 * - Create: Member permission on project required, and the author is the
 *   caller (stamped when the input names none)
 * - Update: Member permission on project required, and the caller is the
 *   author or an admin of the project (a workspace admin or owner)
 * - Delete: Member permission on project required, and the caller is the
 *   author or an admin of the project (a workspace admin or owner)
 */
const validatePermissions = (propName: string, scope: MutationScope) =>
  EXPORTABLE(
    (
      context,
      lambda,
      sideEffect,
      checkPermission,
      propName,
      scope,
    ): PlanWrapperFn =>
      (plan, _, fieldArgs) => {
        const $input = fieldArgs.getRaw(["input", propName]);
        const $observer = context().get("observer");
        const $db = context().get("db");
        const $authzCache = context().get("authzCache");
        const $accessToken = context().get("accessToken");

        sideEffect(
          [$input, $observer, $db, $authzCache, $accessToken],
          async ([input, observer, db, authzCache, accessToken]) => {
            if (!observer) throw new Error("Unauthorized");
            if (!accessToken) throw new Error("Unauthorized");

            if (scope === "create") {
              const { taskId, authorId } = input as InsertPost;

              // A comment is written by its creator, never on someone's behalf
              if (authorId !== undefined && authorId !== observer.id) {
                throw new Error("Unauthorized");
              }

              // Get task to find project for AuthZ check
              const task = await db.query.tasks.findFirst({
                where: (table, { eq }) => eq(table.id, taskId),
                columns: { projectId: true },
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
            } else {
              // Get post to find project for AuthZ check
              const post = await db.query.posts.findFirst({
                where: (table, { eq }) => eq(table.id, input),
                columns: { authorId: true },
                with: { task: { columns: { projectId: true } } },
              });
              if (!post) throw new Error("Post not found");

              const allowed = await checkPermission(
                observer.identityProviderId,
                "project",
                post.task.projectId,
                "member",
                accessToken,
                authzCache,
              );
              if (!allowed) throw new Error("Unauthorized");

              // Only the author edits or deletes their own comment; anyone
              // else must be an admin of the project (a workspace admin or owner)
              if (post.authorId !== observer.id) {
                const isAdmin = await checkPermission(
                  observer.identityProviderId,
                  "project",
                  post.task.projectId,
                  "admin",
                  accessToken,
                  authzCache,
                );
                if (!isAdmin) throw new Error("Unauthorized");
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
          (input as InsertPost | null)?.authorId === undefined
            ? (observer?.id ?? null)
            : undefined,
        );
        const $result = plan();
        ($result as ObjectStep<{ result: PgInsertSingleStep }>)
          .getStepForKey("result")
          .set("author_id", $author);

        return $result;
      },
    [context, lambda, sideEffect, checkPermission, propName, scope],
  );

/**
 * Authorization plugin for posts (comments).
 *
 * Any member can create posts. Update/delete requires author or admin+ role.
 */
const PostPlugin = wrapPlans({
  Mutation: {
    createPost: validatePermissions("post", "create"),
    updatePost: validatePermissions("rowId", "update"),
    deletePost: validatePermissions("rowId", "delete"),
  },
});

export default PostPlugin;
