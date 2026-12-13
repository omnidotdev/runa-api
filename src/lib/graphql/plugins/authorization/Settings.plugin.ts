import { EXPORTABLE } from "graphile-export/helpers";
import { context, sideEffect } from "postgraphile/grafast";
import { wrapPlans } from "postgraphile/utils";

import { checkPermission } from "lib/authz";

import type { PlanWrapperFn } from "postgraphile/utils";

/**
 * Validate settings permissions via PDP.
 *
 * Settings are auto-provisioned on first access and soft-deleted by the
 * identity webhook, so there is no create or delete mutation.
 * - Update: Admin+ permission on organization required
 */
const validatePermissions = (propName: string) =>
  EXPORTABLE(
    (context, sideEffect, checkPermission, propName): PlanWrapperFn =>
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

            // Get settings to find the organization
            const settings = await db.query.settings.findFirst({
              where: (table, { eq }) => eq(table.id, input as string),
              columns: { organizationId: true },
            });
            if (!settings) throw new Error("Settings not found");

            // Check permission on the organization
            const allowed = await checkPermission(
              observer.identityProviderId,
              "organization",
              settings.organizationId,
              "admin",
              accessToken,
              authzCache,
            );
            if (!allowed) throw new Error("Unauthorized");
          },
        );

        return plan();
      },
    [context, sideEffect, checkPermission, propName],
  );

/**
 * Authorization plugin for organization settings.
 *
 * The `settings` table inflects to `Setting`, so the mutation is
 * `updateSetting`; a wrapper keyed by any other name would wrap nothing.
 * - Update: Admin+ role required
 */
const SettingsPlugin = wrapPlans({
  Mutation: {
    updateSetting: validatePermissions("rowId"),
  },
});

export default SettingsPlugin;
