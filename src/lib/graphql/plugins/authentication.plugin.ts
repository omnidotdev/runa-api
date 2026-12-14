import { useGenericAuth } from "@envelop/generic-auth";
import {
  extractOrgClaims,
  verifyAccessToken as verifyJwksToken,
} from "@omnidotdev/providers";
import {
  AuthenticationError,
  createAuthQueryClient,
  createGetOrganizationClaimsFromCache,
  extractBearerToken,
  isIntrospectionQuery,
} from "@omnidotdev/providers/graphql";
import { eq } from "drizzle-orm";

import { fetchWithOutageGrace } from "lib/auth/userInfoOutage";
import {
  AUTH_BASE_URL,
  enforceGatekeeperAudience,
  gatekeeperAudiences,
  isDevEnv,
  protectRoutes,
} from "lib/config/env.config";
import { users } from "lib/db/schema";
import { ensureOrganizationProvisioned } from "lib/idp/provisionOrganization";
import { logSafeError } from "lib/logging/logSafeError";

import type { ResolveUserFn } from "@envelop/generic-auth";
import type { UserInfoClaims } from "@omnidotdev/providers";
import type { InsertUser, SelectUser } from "lib/db/schema";
import type { GraphQLContext } from "lib/graphql/createGraphqlContext";

const queryClient = createAuthQueryClient();

/** Extract organization claims from cached userinfo for a given access token */
export const getOrganizationClaimsFromCache =
  createGetOrganizationClaimsFromCache(queryClient);

/**
 * Verify JWT signature using Gatekeeper's JWKS endpoint.
 * Wraps the shared provider function with Runa-specific config.
 */
async function verifyAccessToken(token: string): Promise<UserInfoClaims> {
  if (!AUTH_BASE_URL) {
    throw new AuthenticationError(
      "AUTH_BASE_URL is not configured",
      "AUTH_CONFIG_MISSING",
    );
  }

  return verifyJwksToken(token, { authBaseUrl: AUTH_BASE_URL });
}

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

    // Validate via external IDP (Gatekeeper). Runa's web sessions carry opaque
    // access tokens, validated by the userinfo call below. A JWT (three
    // dot-separated parts) comes from a resource-bound sign-in, such as the
    // Runa MCP server's: verify its signature and issuer, and require an
    // accepted audience so a token minted for another Omni service is refused
    const isJwtFormat = accessToken.split(".").length === 3;
    if (isJwtFormat) {
      const payload = await verifyAccessToken(accessToken).catch(() => null);
      const audience = (payload as { aud?: string | string[] } | null)?.aud;
      const audiences = (Array.isArray(audience) ? audience : [audience])
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.replace(/\/+$/, ""));
      const accepted =
        !!payload &&
        audiences.some((value) => gatekeeperAudiences.includes(value));

      if (!accepted) {
        if (enforceGatekeeperAudience) {
          throw new AuthenticationError(
            payload
              ? "Access token audience is not accepted by this API"
              : "Access token signature or issuer is invalid",
            "INVALID_TOKEN",
          );
        }
        console.warn(
          "[Auth] JWT would be rejected (audience mode is warn):",
          payload
            ? `aud=${audiences.join(",")}`
            : "invalid signature or issuer",
        );
      }
    }

    // Fetch user claims from userinfo endpoint - this validates the access token
    // and provides the authoritative user identity claims. fetchQuery honors
    // staleTime (ensureQueryData would serve the cached claims however stale,
    // and a server never garbage collects them by default, so a revoked token
    // kept resolving until a restart)
    const claims = await fetchWithOutageGrace(queryClient, {
      queryKey: ["UserInfo", { accessToken }],
      // A token the identity provider stops honoring (expired, or revoked at
      // sign-out) stops resolving once its claims go stale after 30 seconds,
      // and an entry is dropped a minute after its last fetch
      staleTime: 30_000,
      gcTime: 60_000,
      queryFn: async () => {
        const response = await fetch(`${AUTH_BASE_URL}/oauth2/userinfo`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          const body = await response.text().catch(() => "");
          console.error(
            `[Auth] Userinfo failed: ${response.status} ${response.statusText}`,
            body,
          );

          throw new AuthenticationError(
            `Userinfo request failed (${response.status})`,
            "USERINFO_FAILED",
          );
        }

        const userInfoClaims: UserInfoClaims = await response.json();

        return userInfoClaims;
      },
    });

    if (!claims) {
      if (!protectRoutes) return null;

      throw new AuthenticationError(
        "Invalid access token or request failed",
        "INVALID_CLAIMS",
      );
    }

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

    const [user] = await ctx.db
      .insert(users)
      .values(insertedUser)
      .onConflictDoUpdate({
        target: users.identityProviderId,
        set: {
          ...rest,
          updatedAt: new Date().toISOString(),
        },
      })
      .returning();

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
      console.error("[Auth] Organization provisioning failed:", err);
    }

    return user;
  } catch (err) {
    if (err instanceof AuthenticationError) {
      console.error(`[Auth] ${err.code}: ${err.message}`);
    } else {
      console.error("[Auth] Unexpected error:", logSafeError(err));
    }

    return null;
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
