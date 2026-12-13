import { EXPORTABLE } from "graphile-export";
import { context, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import type { InsertUserPreference } from "lib/db/schema";
import type { PlanWrapperFn } from "postgraphile/utils";
import type { MutationScope } from "./types";

/**
 * Validate user preference permissions.
 *
 * Users can only manage their own preferences (self-only operations).
 * - Create: Self-only (userId must match observer), for a project the caller
 *   can see (public, or in one of the caller's workspaces)
 * - Update: Self-only (must own the preference)
 * - Delete: Self-only (must own the preference)
 */
const validatePermissions = (propName: string, scope: MutationScope) =>
  EXPORTABLE(
    (context, sideEffect, propName, scope): PlanWrapperFn =>
      (plan, _, fieldArgs) => {
        const $input = fieldArgs.getRaw(["input", propName]);
        const $observer = context().get("observer");
        const $db = context().get("db");
        const $organizations = context().get("organizations");
        const $apiTokenPrincipal = context().get("apiTokenPrincipal");

        sideEffect(
          [$input, $observer, $db, $organizations, $apiTokenPrincipal],
          async ([input, observer, db, organizations, apiTokenPrincipal]) => {
            if (!observer) throw new Error("Unauthorized");

            if (scope === "create") {
              // For create, verify the userId in the input matches the observer
              const { userId, projectId } = input as InsertUserPreference;
              if (userId !== observer.id) {
                throw new Error("Unauthorized");
              }

              // The project must be one the caller can see, by the same rule
              // reads use: public, or in one of the caller's workspaces (only
              // the token's own workspace for an API token)
              const project = await db.query.projects.findFirst({
                where: (table, { eq }) => eq(table.id, projectId),
                columns: { organizationId: true, isPublic: true },
              });
              const readerOrgIds = apiTokenPrincipal
                ? [apiTokenPrincipal.organizationId]
                : (organizations ?? []).map((org) => org.id);
              if (
                !project ||
                !(
                  project.isPublic ||
                  readerOrgIds.includes(project.organizationId)
                )
              ) {
                throw new Error("Project not found");
              }
            } else {
              // For update/delete, verify the preference belongs to the observer
              const preference = await db.query.userPreferences.findFirst({
                where: (table, { eq }) => eq(table.id, input),
              });

              if (!preference) {
                throw new Error("Not found");
              }

              if (preference.userId !== observer.id) {
                throw new Error("Unauthorized");
              }
            }
          },
        );

        return plan();
      },
    [context, sideEffect, propName, scope],
  );

/**
 * Authorization plugin for user preferences.
 *
 * Enforces self-only access: users can only manage their own preferences.
 */
const UserPreferencePlugin = wrapPlans({
  Mutation: {
    createUserPreference: validatePermissions("userPreference", "create"),
    updateUserPreference: validatePermissions("rowId", "update"),
    deleteUserPreference: validatePermissions("rowId", "delete"),
  },
});

export default UserPreferencePlugin;
