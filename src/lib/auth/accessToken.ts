import { createHash, timingSafeEqual } from "node:crypto";

import {
  ACCESS_TOKEN_ERROR,
  AuthenticationError,
  createAccessTokenVerifier,
  createAuthQueryClient,
  isJwtFormat,
} from "@omnidotdev/providers/graphql";

import {
  AUTH_BASE_URL,
  enforceGatekeeperAudience,
  gatekeeperAudiences,
  gatekeeperMcpAudiences,
} from "lib/config/env.config";

import type { UserInfoClaims } from "@omnidotdev/providers";
import type {
  AccessTokenVerifier,
  AccessTokenVerifierConfig,
} from "@omnidotdev/providers/graphql";

/**
 * Gatekeeper access token checks for Runa's user-facing routes.
 *
 * Runa's web sessions carry opaque access tokens (runa-app has no Gatekeeper
 * resource), validated by userinfo. A JWT access token must name one of this
 * API's audiences, so a token minted for another Omni API, or for a
 * third-party app the user approved for another product, is refused without
 * a userinfo call.
 *
 * The hosted Runa MCP server's tokens (aud https://mcp.runa.omni.dev) are
 * accepted only on GraphQL requests runa-mcp itself forwards, which carry its
 * service key in `x-runa-mcp-key`. A third-party MCP client holding such a
 * token cannot call the API directly with it, and the media routes never
 * accept it.
 *
 * In `log` mode a JWT refused for its audience is still accepted the way it
 * was before this check (GraphQL: the MCP audience; media: any Gatekeeper
 * access token) and one warning line logs its `aud` and `azp`. Every other
 * refusal applies in both modes
 */

/** The route family a token is presented to */
type Surface = "graphql" | "media";

type RunaTokenVerifierConfig = {
  /** Gatekeeper base URL, also the expected issuer */
  authBaseUrl: string;
  /** This API's own audiences */
  apiAudiences: readonly string[];
  /** The hosted MCP server's audiences, accepted only through its channel */
  mcpAudiences: readonly string[];
  /** Whether an audience refusal is enforced or only logged */
  enforce: boolean;
  /** Userinfo cache shared with the organization claims reader */
  queryClient: AccessTokenVerifierConfig["queryClient"];
  /** Key set override (tests) */
  jwks?: AccessTokenVerifierConfig["jwks"];
  /** Fetch override (tests) */
  fetch?: typeof fetch;
};

type VerifyOptions = {
  surface: Surface;
  /** Whether the request carries the Runa MCP server's service key */
  viaMcp?: boolean;
};

/** Most log-mode verifiers kept, one per distinct foreign audience set */
const MAX_LEGACY_VERIFIERS = 64;

const normalize = (value: string): string => value.replace(/\/+$/, "");

/** Read `aud` and `azp` from a JWT whose signature the verifier already checked */
const readAudience = (token: string): { aud: string[]; azp?: string } => {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as { aud?: unknown; azp?: unknown };
    const aud = (Array.isArray(payload.aud) ? payload.aud : [payload.aud])
      .filter((value): value is string => typeof value === "string")
      .map(normalize);
    return {
      aud,
      azp: typeof payload.azp === "string" ? payload.azp : undefined,
    };
  } catch {
    return { aud: [] };
  }
};

/**
 * Create the token checker for Runa's GraphQL and media routes
 * @param config - Identity provider URL, audiences and rollout mode
 */
const createRunaTokenVerifier = (config: RunaTokenVerifierConfig) => {
  const shared = {
    authBaseUrl: config.authBaseUrl,
    queryClient: config.queryClient,
    jwks: config.jwks,
    fetch: config.fetch,
  };

  const api = createAccessTokenVerifier({
    ...shared,
    audience: config.apiAudiences,
  });
  const mcp = createAccessTokenVerifier({
    ...shared,
    audience: [...config.apiAudiences, ...config.mcpAudiences],
  });

  // Log mode only: verifiers for the audiences tokens actually carry, so a
  // foreign token still gets its signature, issuer, expiry and userinfo
  // checked the way it did before
  const legacy = new Map<string, AccessTokenVerifier>();
  const legacyVerifier = (audiences: string[]): AccessTokenVerifier => {
    const key = [...audiences].sort().join(" ");
    let verifier = legacy.get(key);
    if (!verifier) {
      if (legacy.size >= MAX_LEGACY_VERIFIERS) legacy.clear();
      verifier = createAccessTokenVerifier({ ...shared, audience: audiences });
      legacy.set(key, verifier);
    }
    return verifier;
  };

  /**
   * Verify a bearer access token and resolve its userinfo claims
   * @throws {AuthenticationError} When the token is refused or cannot be checked
   */
  const verify = async (
    token: string,
    { surface, viaMcp = false }: VerifyOptions,
  ): Promise<UserInfoClaims> => {
    if (viaMcp && surface === "graphql") {
      return (await mcp.verify(token)).claims;
    }

    try {
      return (await api.verify(token)).claims;
    } catch (err) {
      if (
        config.enforce ||
        !(err instanceof AuthenticationError) ||
        err.code !== ACCESS_TOKEN_ERROR.invalidAudience ||
        !isJwtFormat(token)
      ) {
        throw err;
      }

      const { aud, azp } = readAudience(token);
      if (aud.length === 0) throw err;

      // GraphQL accepted only the MCP audience before; the media routes
      // accepted any access token userinfo honored
      const fallback = surface === "graphql" ? mcp : legacyVerifier(aud);
      const { claims } = await fallback.verify(token);
      console.warn(
        `[Auth] Accepted a token this API refuses in enforce mode (surface=${surface} aud=${aud.join(",")} azp=${azp ?? "none"})`,
      );
      return claims;
    }
  };

  return { verify };
};

type RunaTokenVerifier = ReturnType<typeof createRunaTokenVerifier>;

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/**
 * Whether a request carries the hosted Runa MCP server's service key.
 * Compares fixed-length digests in constant time; an unset key matches nothing
 * @param presented - The request's `x-runa-mcp-key` header
 * @param configuredKey - `RUNA_MCP_SERVICE_KEY`
 */
const isRunaMcpRequest = (
  presented: string | null | undefined,
  configuredKey: string | null | undefined,
): boolean => {
  const expected = configuredKey?.trim();
  const value = presented?.trim();
  if (!expected || !value) return false;

  return timingSafeEqual(sha256(value), sha256(expected));
};

/**
 * Userinfo cache for user tokens, shared by the verifier and the organization
 * claims reader (`createGetOrganizationClaimsFromCache`)
 */
const authQueryClient = createAuthQueryClient();

let verifier: RunaTokenVerifier | undefined;

/**
 * The verifier for this deployment's identity provider and audiences
 * @throws {AuthenticationError} When AUTH_BASE_URL is not configured
 */
const getRunaTokenVerifier = (): RunaTokenVerifier => {
  if (!AUTH_BASE_URL) {
    throw new AuthenticationError(
      "AUTH_BASE_URL is not configured",
      "AUTH_CONFIG_MISSING",
    );
  }

  verifier ??= createRunaTokenVerifier({
    authBaseUrl: AUTH_BASE_URL,
    apiAudiences: gatekeeperAudiences,
    mcpAudiences: gatekeeperMcpAudiences,
    enforce: enforceGatekeeperAudience,
    queryClient: authQueryClient,
  });
  return verifier;
};

export {
  authQueryClient,
  createRunaTokenVerifier,
  getRunaTokenVerifier,
  isRunaMcpRequest,
};
