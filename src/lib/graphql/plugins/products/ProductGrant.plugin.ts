import { EXPORTABLE } from "graphile-export";
import { context, lambda } from "postgraphile/grafast";
import { gql, makeExtendSchemaPlugin } from "postgraphile/utils";

import { checkPermission } from "lib/authz";
import {
  listProjectProductGrants,
  productGrantProjectId,
  revokeProjectProductGrant,
} from "lib/products/projectGrants";

/**
 * Project settings for first-party products (Halcyon) a member connected to
 * a project. The grant table is hidden from auto-CRUD (SmartTag `-*`); these
 * are its only GraphQL surface. Listing needs `member` on the project,
 * revoking needs `admin` on it (checked against the grant's own project). A
 * grant is created only through the product's own routes
 */

/** Reads one property off a returned plain-object result (or null) */
const rowField = (key: string) =>
  EXPORTABLE(
    (lambda, key) =>
      // biome-ignore lint/suspicious/noExplicitAny: grafast plan step
      ($row: any) =>
        lambda(
          $row,
          (r) => (r as Record<string, unknown> | null)?.[key] ?? null,
        ),
    [lambda, key],
  );

const ProductGrantPlugin = makeExtendSchemaPlugin(() => ({
  typeDefs: gql`
    "A first-party product connected to a project."
    type ProjectProductGrant {
      id: UUID
      "Product id, e.g. halcyon."
      product: String
      "Product display name."
      productName: String
      "Column the product files its tasks in."
      columnTitle: String
      createdAt: String
    }

    type RevokeProductProjectGrantPayload {
      id: UUID
      revoked: Boolean
    }

    input RevokeProductProjectGrantInput {
      id: UUID!
    }

    extend type Query {
      "Products connected to a project (requires project member)."
      projectProductGrants(projectId: UUID!): [ProjectProductGrant!]
    }

    extend type Mutation {
      "Disconnect a product from a project (requires project admin)."
      revokeProductProjectGrant(
        input: RevokeProductProjectGrantInput!
      ): RevokeProductProjectGrantPayload
    }
  `,
  plans: {
    ProjectProductGrant: {
      id: rowField("id"),
      product: rowField("product"),
      productName: rowField("productName"),
      columnTitle: rowField("columnTitle"),
      createdAt: rowField("createdAt"),
    },
    RevokeProductProjectGrantPayload: {
      id: rowField("id"),
      revoked: rowField("revoked"),
    },
    Query: {
      projectProductGrants: EXPORTABLE(
        (context, lambda, checkPermission, listProjectProductGrants) =>
          // biome-ignore lint/suspicious/noExplicitAny: grafast plan signature
          (_$root: any, fieldArgs: any) => {
            const $projectId = fieldArgs.getRaw("projectId");
            const $observer = context().get("observer");
            const $accessToken = context().get("accessToken");
            const $authzCache = context().get("authzCache");
            return lambda(
              [$observer, $accessToken, $authzCache, $projectId],
              // biome-ignore lint/suspicious/noExplicitAny: grafast lambda values
              async ([observer, accessToken, authzCache, projectId]: any) => {
                if (!observer || !accessToken) throw new Error("Unauthorized");
                const ok = await checkPermission(
                  observer.identityProviderId,
                  "project",
                  projectId,
                  "member",
                  accessToken,
                  authzCache,
                );
                if (!ok) throw new Error("Unauthorized");
                return listProjectProductGrants(projectId);
              },
              false,
            );
          },
        [context, lambda, checkPermission, listProjectProductGrants],
      ),
    },
    Mutation: {
      revokeProductProjectGrant: EXPORTABLE(
        (
          context,
          lambda,
          checkPermission,
          productGrantProjectId,
          revokeProjectProductGrant,
        ) =>
          // biome-ignore lint/suspicious/noExplicitAny: grafast plan signature
          (_$root: any, fieldArgs: any) => {
            const $input = fieldArgs.getRaw("input");
            const $observer = context().get("observer");
            const $accessToken = context().get("accessToken");
            const $authzCache = context().get("authzCache");
            return lambda(
              [$observer, $accessToken, $authzCache, $input],
              // biome-ignore lint/suspicious/noExplicitAny: grafast lambda values
              async ([observer, accessToken, authzCache, input]: any) => {
                if (!observer || !accessToken) throw new Error("Unauthorized");
                const projectId = await productGrantProjectId(input.id);
                if (!projectId) throw new Error("Not found");
                const ok = await checkPermission(
                  observer.identityProviderId,
                  "project",
                  projectId,
                  "admin",
                  accessToken,
                  authzCache,
                );
                if (!ok) throw new Error("Unauthorized");
                const revoked = await revokeProjectProductGrant(input.id);
                return { id: input.id, revoked };
              },
              false,
            );
          },
        [
          context,
          lambda,
          checkPermission,
          productGrantProjectId,
          revokeProjectProductGrant,
        ],
      ),
    },
  },
}));

export default ProductGrantPlugin;
