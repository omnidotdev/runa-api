import { verifyAccessToken } from "@omnidotdev/providers";

import { checkPermission } from "lib/authz";
import { AUTH_BASE_URL, productServiceKeysConfig } from "lib/config/env.config";
import { dbPool } from "lib/db/db";
import { isWithinLimit } from "lib/entitlements";
import {
  FEATURE_KEYS,
  billingBypassOrgIds,
} from "lib/graphql/plugins/authorization/constants";
import { createProductGrantService } from "lib/products/grants";
import { createProductRoutes } from "lib/products/productRoutes";
import { events } from "lib/providers";
import { indexComment, indexTask } from "lib/search";

/** Product grants backed by the database, Warden, billing, events, and search */
const productGrantService = createProductGrantService({
  db: dbPool,
  // the member's own relation, checked without an access token: authorization
  // runs on the service's key
  hasProjectRelation: (memberId, projectId, relation) =>
    checkPermission(memberId, "project", projectId, relation, ""),
  withinTaskLimit: (organizationId, currentTotal) =>
    isWithinLimit(
      { organizationId },
      FEATURE_KEYS.MAX_TASKS,
      currentTotal,
      billingBypassOrgIds,
    ),
  emit: (event) => events.emit(event),
  indexTask,
  indexComment,
});

/** The product routes the server mounts */
const productRoutes = createProductRoutes({
  service: productGrantService,
  serviceKeys: productServiceKeysConfig,
  verifyJwt: async (token) => {
    if (!AUTH_BASE_URL) throw new Error("AUTH_BASE_URL is not configured");
    return verifyAccessToken(token, { authBaseUrl: AUTH_BASE_URL });
  },
});

export default productRoutes;
