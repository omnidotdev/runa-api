import { createHash, timingSafeEqual } from "node:crypto";

import { Elysia, t } from "elysia";

import { AUTHZ_API_URL, AUTHZ_SERVICE_KEY } from "lib/config/env.config";
import {
  buildExpectedTuples,
  computeDrift,
  fetchAllTuplesFromPDP,
  reconcileStructuralTuples,
} from "./reconcile";

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/**
 * Whether the caller presented the Warden service key. Refuses everyone when
 * the key is unset, so the routes never open up on a missing config.
 */
export const hasServiceKey = (presented: string | undefined): boolean =>
  !!AUTHZ_SERVICE_KEY &&
  !!presented &&
  timingSafeEqual(sha256(presented), sha256(AUTHZ_SERVICE_KEY));

/**
 * Authorization routes for tuple export and reconciliation. Every route needs
 * the Warden service key in `x-service-key`.
 */
const authzRoutes = new Elysia({ prefix: "/authz" })
  .get(
    "/tuples",
    async ({ headers, set }) => {
      if (!hasServiceKey(headers["x-service-key"])) {
        set.status = 401;
        return { error: "Invalid or missing service key" };
      }

      const { orgWorkspaceTuples, workspaceProjectTuples } =
        await buildExpectedTuples();

      const tuples = [...orgWorkspaceTuples, ...workspaceProjectTuples];

      return {
        tuples,
        count: tuples.length,
        breakdown: {
          orgWorkspace: orgWorkspaceTuples.length,
          workspaceProject: workspaceProjectTuples.length,
        },
        exportedAt: new Date().toISOString(),
      };
    },
    {
      headers: t.Object({
        "x-service-key": t.Optional(t.String()),
      }),
    },
  )
  .get(
    "/drift",
    async ({ headers, set }) => {
      if (!hasServiceKey(headers["x-service-key"])) {
        set.status = 401;
        return { error: "Invalid or missing service key" };
      }

      if (!AUTHZ_API_URL) {
        set.status = 400;
        return { error: "AuthZ is disabled or not configured" };
      }

      const { orgWorkspaceTuples, workspaceProjectTuples } =
        await buildExpectedTuples();
      const expectedTuples = [...orgWorkspaceTuples, ...workspaceProjectTuples];

      const actualTuples = await fetchAllTuplesFromPDP();
      const { missing, orphaned } = computeDrift(expectedTuples, actualTuples);

      return {
        expected: expectedTuples.length,
        actual: actualTuples.length,
        missing: missing.length,
        orphaned: orphaned.length,
        missingTuples: missing,
        orphanedTuples: orphaned,
        hasDrift: missing.length > 0 || orphaned.length > 0,
        checkedAt: new Date().toISOString(),
      };
    },
    {
      headers: t.Object({
        "x-service-key": t.Optional(t.String()),
      }),
    },
  )
  .post(
    "/reconcile",
    async ({ headers, body, set }) => {
      if (!hasServiceKey(headers["x-service-key"])) {
        set.status = 401;
        return { error: "Invalid or missing service key" };
      }

      if (!AUTHZ_API_URL) {
        set.status = 400;
        return { error: "AuthZ is disabled or not configured" };
      }

      const result = await reconcileStructuralTuples({
        deleteOrphans: body?.deleteOrphans ?? false,
        dryRun: body?.dryRun ?? false,
      });

      return {
        success: result.errors.length === 0,
        expected: result.expected,
        actual: result.actual,
        missing: result.missing,
        orphaned: result.orphaned,
        stale: result.stale,
        written: result.written,
        deleted: result.deleted,
        dryRun: result.dryRun,
        errors: result.errors,
        ...(result.dryRun && {
          missingTuples: result.missingTuples,
          orphanedTuples: result.orphanedTuples,
          staleTuples: result.staleTuples,
        }),
        reconciledAt: new Date().toISOString(),
      };
    },
    {
      headers: t.Object({
        "x-service-key": t.Optional(t.String()),
      }),
      body: t.Optional(
        t.Object({
          deleteOrphans: t.Optional(t.Boolean()),
          dryRun: t.Optional(t.Boolean()),
        }),
      ),
    },
  );

export default authzRoutes;
