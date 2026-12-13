import { EXPORTABLE } from "graphile-export";
import { constant, context, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import { checkPermission } from "lib/authz";
import { isWithinLimit } from "lib/entitlements";
import { FEATURE_KEYS, billingBypassOrgIds } from "./constants";

import type { InsertProject } from "lib/db/schema";
import type { PlanWrapperFn } from "postgraphile/utils";
import type { MutationScope } from "./types";

/**
 * Validate project permissions via PDP.
 *
 * - Create: Admin permission on organization required (with tier limits);
 *   the status column must belong to the same workspace
 * - Update: Admin permission on project required; a new status column must
 *   belong to the project's own workspace. The workspace itself is not
 *   patchable (see SmartTag.plugin.ts), so a project never changes workspace
 * - Delete: Admin permission on project required
 *
 * Note: Member tuples are synced to PDP by IDP (Gatekeeper), so we rely
 * entirely on PDP checks. No local member table fallback.
 */
const validatePermissions = (propName: string, scope: MutationScope) =>
  EXPORTABLE(
    (
      constant,
      context,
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
        // Only updateProject carries a `patch`; reading it for other mutations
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
              const { organizationId, projectColumnId } =
                input as InsertProject;

              // Check admin permission on organization
              const allowed = await checkPermission(
                observer.identityProviderId,
                "organization",
                organizationId,
                "admin",
                accessToken,
                authzCache,
              );
              if (!allowed) throw new Error("Unauthorized");

              // A project's status column is a workspace-level row; a new
              // project must start in one of its own workspace's columns
              const projectColumn = await db.query.projectColumns.findFirst({
                where: (table, { eq }) => eq(table.id, projectColumnId),
                columns: { organizationId: true },
              });
              if (projectColumn?.organizationId !== organizationId) {
                throw new Error("Project column not found");
              }

              // Get settings for tier limit check (may not exist yet)
              const settings = await db.query.settings.findFirst({
                where: (table, { eq }) =>
                  eq(table.organizationId, organizationId),
              });

              const totalProjects = await withPgClient(null, async (client) => {
                const result = await client.query({
                  text: "SELECT count(*)::int as total FROM project WHERE organization_id = $1",
                  values: [organizationId],
                });
                return (
                  (result.rows[0] as { total: number } | undefined)?.total ?? 0
                );
              });

              // Use settings for tier check, or allow if no settings yet (free tier)
              const withinLimit = await isWithinLimit(
                settings ?? { organizationId },
                FEATURE_KEYS.MAX_PROJECTS,
                totalProjects,
                billingBypassOrgIds,
              );
              if (!withinLimit)
                throw new Error("Maximum number of projects reached");
            } else {
              // For update/delete, check permission on the project
              const projectId = input as string;

              const allowed = await checkPermission(
                observer.identityProviderId,
                "project",
                projectId,
                "admin",
                accessToken,
                authzCache,
              );
              if (!allowed) throw new Error("Unauthorized");

              // A project's status column is a workspace-level row; moving the
              // project to another column must stay within its own workspace
              const targetProjectColumnId = (
                patch as { projectColumnId?: string } | null
              )?.projectColumnId;
              if (scope === "update" && targetProjectColumnId) {
                const [project, projectColumn] = await Promise.all([
                  db.query.projects.findFirst({
                    where: (table, { eq }) => eq(table.id, projectId),
                    columns: { organizationId: true },
                  }),
                  db.query.projectColumns.findFirst({
                    where: (table, { eq }) =>
                      eq(table.id, targetProjectColumnId),
                    columns: { organizationId: true },
                  }),
                ]);
                if (!project) throw new Error("Project not found");
                if (projectColumn?.organizationId !== project.organizationId) {
                  throw new Error("Project column not found");
                }
              }
            }
          },
        );

        return plan();
      },
    [
      constant,
      context,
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
 * Authorization plugin for projects.
 *
 * Enforces admin+ requirement for project management.
 * Enforces tier-based project limits.
 */
const ProjectPlugin = wrapPlans({
  Mutation: {
    createProject: validatePermissions("project", "create"),
    updateProject: validatePermissions("rowId", "update"),
    deleteProject: validatePermissions("rowId", "delete"),
  },
});

export default ProjectPlugin;
