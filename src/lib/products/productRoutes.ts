import { Elysia, t } from "elysia";

import { isUuid } from "lib/accountExport/accountExportAuth";
import { PRODUCT_TEXT_LIMITS, isIdempotencyKey } from "lib/products/grants";
import {
  authenticateProduct,
  parseProductServiceKeys,
  resolveMemberToken,
} from "lib/products/productAuth";

import type { GrantFailure, ProductGrantService } from "lib/products/grants";
import type { VerifyJwt } from "lib/products/productAuth";
import type { FirstPartyProduct } from "lib/products/registry";

interface ProductRouteDeps {
  service: ProductGrantService;
  /** `PRODUCT_SERVICE_KEYS`, read on every request */
  serviceKeys: () => string | undefined;
  /** Gatekeeper JWT verification (signature, issuer, expiry) */
  verifyJwt: VerifyJwt;
}

/** Header a product relays the signed-in member's Gatekeeper token in */
const MEMBER_TOKEN_HEADER = "x-runa-member-token";

/** Header a product sends to file a task at most once per key and grant */
const IDEMPOTENCY_KEY_HEADER = "idempotency-key";

const FAILURE_STATUS: Record<GrantFailure, number> = {
  not_found: 404,
  forbidden: 403,
  limit_reached: 409,
};

const FAILURE_MESSAGE: Record<GrantFailure, string> = {
  not_found: "Not found",
  forbidden: "Forbidden",
  limit_reached: "The workspace has reached its task limit",
};

/**
 * Routes a first-party product (Halcyon) calls to connect a workspace project
 * and file tasks in it. Every call carries `Authorization: Bearer <product
 * service key>`; only the key's SHA-256 is configured (`PRODUCT_SERVICE_KEYS`),
 * and with none configured every call is refused (503). Listing and granting
 * projects also need `X-Runa-Member-Token`, a Gatekeeper JWT issued to the
 * product's own API for the member acting, whose Warden `member` relation on
 * the project is checked. Filing a task, commenting, and revoking need only
 * the product key: the grant is the authorization. Responses never carry
 * internal detail
 *
 * - `GET /products/projects?organizationId=` projects the member can connect
 * - `POST /products/grants` `{ organizationId, projectId, columnId }`
 * - `DELETE /products/grants/:grantId`
 * - `POST /products/grants/:grantId/tasks` `{ title, description }`, with an
 *   optional `Idempotency-Key` (8 to 128 of `A-Za-z0-9_-`): a key already used
 *   under the grant answers with the task filed then (200, same shape)
 * - `POST /products/tasks/:taskId/comments` `{ body }`
 */
export const createProductRoutes = ({
  service,
  serviceKeys,
  verifyJwt,
}: ProductRouteDeps) => {
  let cachedRaw: string | undefined;
  let cachedKeys = new Map<string, Buffer>();
  const configuredKeys = () => {
    const raw = serviceKeys();
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedKeys = parseProductServiceKeys(raw);
    }
    return cachedKeys;
  };

  /** The calling product, or the refusal to send */
  const authenticate = (
    authorization: string | undefined,
    set: { status?: number | string },
  ): FirstPartyProduct | { error: string } => {
    const auth = authenticateProduct(authorization, configuredKeys());
    if (auth.status === "ok") return auth.product;
    if (auth.status === "unconfigured") {
      console.error("[products] refused: PRODUCT_SERVICE_KEYS is not set");
      set.status = 503;
      return { error: "Product access is unavailable" };
    }
    set.status = 401;
    return { error: "Unauthorized" };
  };

  /** The member the product acts for, from the relayed token */
  const member = (
    headers: Record<string, string | undefined>,
    product: FirstPartyProduct,
  ) => resolveMemberToken(headers[MEMBER_TOKEN_HEADER], product, verifyJwt);

  const refuse = (
    error: GrantFailure,
    set: { status?: number | string },
  ): { error: string } => {
    set.status = FAILURE_STATUS[error];
    return { error: FAILURE_MESSAGE[error] };
  };

  return new Elysia({ name: "product-grants", prefix: "/products" })
    .get(
      "/projects",
      async ({ headers, query, set }) => {
        const product = authenticate(headers.authorization, set);
        if ("error" in product) return product;

        const memberId = await member(headers, product);
        if (!memberId) return refuse("forbidden", set);

        const projects = await service.productProjects({
          product,
          memberId,
          organizationId: query.organizationId,
        });
        return { projects };
      },
      { query: t.Object({ organizationId: t.String({ minLength: 1 }) }) },
    )
    .post(
      "/grants",
      async ({ headers, body, set }) => {
        const product = authenticate(headers.authorization, set);
        if ("error" in product) return product;

        const memberId = await member(headers, product);
        if (!memberId) return refuse("forbidden", set);

        const result = await service.grantProjectToProduct({
          product,
          memberId,
          organizationId: body.organizationId,
          projectId: body.projectId,
          columnId: body.columnId,
        });
        if (!result.ok) return refuse(result.error, set);
        return { grant: result.value };
      },
      {
        body: t.Object({
          organizationId: t.String({ minLength: 1 }),
          projectId: t.String({ minLength: 1 }),
          columnId: t.String({ minLength: 1 }),
        }),
      },
    )
    .delete("/grants/:grantId", async ({ headers, params, set }) => {
      const product = authenticate(headers.authorization, set);
      if ("error" in product) return product;

      const revoked = await service.revokeProductProjectGrant({
        product,
        grantId: params.grantId,
      });
      return { revoked };
    })
    .post(
      "/grants/:grantId/tasks",
      async ({ headers, params, body, set }) => {
        const product = authenticate(headers.authorization, set);
        if ("error" in product) return product;
        if (!isUuid(params.grantId)) return refuse("not_found", set);

        const idempotencyKey = headers[IDEMPOTENCY_KEY_HEADER];
        if (idempotencyKey !== undefined && !isIdempotencyKey(idempotencyKey)) {
          set.status = 400;
          return { error: "Invalid idempotency key" };
        }

        const result = await service.createTaskForProduct({
          product,
          grantId: params.grantId,
          title: body.title,
          description: body.description ?? "",
          idempotencyKey,
        });
        if (!result.ok) return refuse(result.error, set);
        return { task: result.value };
      },
      {
        body: t.Object({
          title: t.String({
            minLength: 1,
            maxLength: PRODUCT_TEXT_LIMITS.title,
          }),
          description: t.Optional(
            t.String({ maxLength: PRODUCT_TEXT_LIMITS.description }),
          ),
        }),
      },
    )
    .post(
      "/tasks/:taskId/comments",
      async ({ headers, params, body, set }) => {
        const product = authenticate(headers.authorization, set);
        if ("error" in product) return product;

        const result = await service.commentOnProductTask({
          product,
          taskId: params.taskId,
          body: body.body,
        });
        if (!result.ok) return refuse(result.error, set);
        return { comment: result.value };
      },
      {
        body: t.Object({
          body: t.String({
            minLength: 1,
            maxLength: PRODUCT_TEXT_LIMITS.comment,
          }),
        }),
      },
    );
};
