import { useGenericAuth } from "@envelop/generic-auth";
import { extractOrgClaims } from "@omnidotdev/providers";
import { upsertActiveUser } from "@omnidotdev/providers/deleted-identity";
import {
  AuthenticationError,
  createGetOrganizationClaimsFromCache,
  extractBearerToken,
  isIntrospectionQuery,
  isJwtFormat,
} from "@omnidotdev/providers/graphql";
import { eq } from "drizzle-orm";

import {
  authQueryClient,
  getGatekeeperVerifiers,
  isRunaMcpRequest,
} from "lib/auth/verifiers";
import {
  isDevEnv,
  protectRoutes,
  runaMcpServiceKey,
} from "lib/config/env.config";
import { users } from "lib/db/schema";
import { isTokenRefused, sessionUnavailable } from "lib/graphql/sessionErrors";
import { ensureOrganizationProvisioned } from "lib/idp/provisionOrganization";
import describeError from "lib/logging/describeError";

import type { ResolveUserFn } from "@envelop/generic-auth";
import type { UserInfoClaims } from "@omnidotdev/providers";
import type { GatekeeperVerifiers } from "lib/auth/verifiers";
import type { InsertUser, SelectUser } from "lib/db/schema";
import type { GraphQLContext } from "lib/graphql/createGraphqlContext";

/** Extract organization claims from cached userinfo for a given access token */
export const getOrganizationClaimsFromCache =
  createGetOrganizationClaimsFromCache(authQueryClient);

/**
 * Check a GraphQL request's Gatekeeper access token and resolve its userinfo
 * claims. An opaque token must come from one of Runa's sign-in clients and a
 * JWT must name this API's audience. The hosted Runa MCP server's audience is
 * accepted only when runa-mcp itself forwards the token with its service key.
 * In log mode a token refused only by those rules is still accepted and
 * logged, but a JWT naming neither this API nor the MCP server stays refused,
 * as it was before the audience check
 * @param accessToken - The request's bearer token
 * @param request - The GraphQL request, for the service key header
 * @param verifiers - The verifiers to use (tests)
 * @throws {AuthenticationError} When the token is refused or cannot be checked
 */
export const verifyGraphqlAccessToken = async (
  accessToken: string,
  request: Request,
  verifiers: GatekeeperVerifiers = getGatekeeperVerifiers(),
): Promise<UserInfoClaims> => {
  if (!isJwtFormat(accessToken)) {
    return (await verifiers.api.verify(accessToken)).claims;
  }

  if (
    isRunaMcpRequest(request.headers.get("x-runa-mcp-key"), runaMcpServiceKey())
  ) {
    return (await verifiers.mcp.verify(accessToken)).claims;
  }

  // GraphQL already refused a JWT naming neither audience, so log mode keeps
  // that floor and waives only the MCP audience sent without the key
  if (verifiers.mode === "log") await verifiers.mcp.verify(accessToken);

  return (await verifiers.api.verify(accessToken)).claims;
};

/**
 * Validate user session and resolve user if successful.
 * @see https://the-guild.dev/graphql/envelop/plugins/use-generic-auth#getting-started
 */
const resolveUser: ResolveUserFn<SelectUser, GraphQLContext> = async (ctx) => {
  try {
    // API-token principal (ACCEPT_API_TOKENS on + a valid `runa_` token whose
    // creator is still a member of its workspace, resolved in
    // createGraphqlContext): the request acts as the token's creator. Load that
    // user directly, bypassing the Gatekeeper userinfo path (a token is not an
    // OIDC session). Per-operation scopes are then enforced by the scope-gate
    // plugin, and every permission check runs on the request's authz cache,
    // which is bound to the token's workspace, so the creator's other
    // workspaces stay out of reach
    if (ctx.apiTokenPrincipal) {
      const [tokenUser] = await ctx.db
        .select()
        .from(users)
        .where(eq(users.identityProviderId, ctx.apiTokenPrincipal.createdBy));
      return tokenUser ?? null;
    }

    const accessToken = extractBearerToken(
      ctx.request.headers.get("authorization"),
    );

    if (!accessToken) {
      if (!protectRoutes) return null;

      // Allow unauthenticated introspection queries in development (e.g., for graphql-codegen)
      if (isDevEnv) {
        const params = (ctx as { params?: { query?: string } }).params;
        if (isIntrospectionQuery(params?.query)) return null;
      }

      throw new AuthenticationError(
        "Invalid or missing access token",
        "MISSING_TOKEN",
      );
    }

    // Validate via the identity provider (Gatekeeper). Userinfo claims are
    // revalidated every 30 seconds, so a revoked token stops resolving
    // quickly, and a short identity provider outage serves a token's last
    // verified claims
    const claims = await verifyGraphqlAccessToken(accessToken, ctx.request);

    if (!claims.email)
      throw new AuthenticationError(
        "Missing required 'email' claim",
        "MISSING_EMAIL_CLAIM",
      );

    const insertedUser: InsertUser = {
      identityProviderId: claims.sub,
      name: claims.name ?? claims.preferred_username ?? claims.email,
      avatarUrl: claims.picture,
      email: claims.email,
    };

    const { identityProviderId, ...rest } = insertedUser;

    // An existing user is refreshed with no identity lock: `user.deleted`
    // records the account and deletes its user in one transaction, so a user
    // found here belongs to an account not yet deleted. Every path that
    // creates a user row must go through `upsertActiveUser`, or this lookup
    // would let a deleted account back in
    const [existing] = await ctx.db
      .update(users)
      .set({ ...rest, updatedAt: new Date().toISOString() })
      .where(eq(users.identityProviderId, identityProviderId))
      .returning();

    // A missing user is created under the identity lock shared with
    // `user.deleted`, and refused (null) once the account was deleted, since
    // its token can outlive the deletion
    const user =
      existing ??
      (await upsertActiveUser(ctx.db, identityProviderId, async (tx) => {
        const [upserted] = await tx
          .insert(users)
          .values(insertedUser)
          .onConflictDoUpdate({
            target: users.identityProviderId,
            set: { ...rest, updatedAt: new Date().toISOString() },
          })
          .returning();

        return upserted;
      }));

    if (!user) {
      console.warn("[Auth] Sign-in refused: the account was deleted");
      return null;
    }

    // Lazily provision the user's organizations (default project columns +
    // settings) on first access. Organization creation events are delivered
    // out-of-band and may never reach this service, so we self-heal here to
    // guarantee any reachable org is usable. Non-fatal: never blocks auth.
    try {
      await Promise.all(
        extractOrgClaims(claims).map((org) =>
          ensureOrganizationProvisioned(org.id),
        ),
      );
    } catch (err) {
      console.error(
        "[Auth] Organization provisioning failed:",
        describeError(err),
      );
    }

    return user;
  } catch (err) {
    if (err instanceof AuthenticationError) {
      console.error(`[Auth] ${err.code}: ${err.message}`);
    } else {
      console.error("[Auth] Unexpected error:", describeError(err));
    }

    // A refused token reads as signed out. Anything else (the identity
    // provider or the database failing) says nothing about the caller, so the
    // request fails and their session is kept
    if (isTokenRefused(err)) return null;

    throw sessionUnavailable();
  }
};

/**
 * Authentication plugin.
 *
 * Uses "resolve-only" mode to allow unauthenticated queries (public board access).
 * Mutations are protected by authorization plugins that check for observer.
 *
 * @see https://the-guild.dev/graphql/envelop/plugins/use-generic-auth
 */
const authenticationPlugin = useGenericAuth({
  contextFieldName: "observer",
  resolveUserFn: resolveUser,
  mode: "resolve-only",
});

export default authenticationPlugin;
