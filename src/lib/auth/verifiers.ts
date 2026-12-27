import { createHash, timingSafeEqual } from "node:crypto";

import {
  AuthenticationError,
  createAccessTokenVerifier,
  createAuthQueryClient,
  resolveAccessTokenMode,
} from "@omnidotdev/providers/graphql";

import {
  AUTH_BASE_URL,
  AUTH_CLIENT_IDS,
  GATEKEEPER_AUDIENCE_MODE,
  gatekeeperAudiences,
  gatekeeperMcpAudiences,
} from "lib/config/env.config";

import type {
  AccessTokenMode,
  AccessTokenVerifier,
  AccessTokenVerifierConfig,
} from "@omnidotdev/providers/graphql";

/**
 * Gatekeeper access token verifiers for Runa's user-facing routes.
 *
 * Runa's web sessions carry opaque access tokens, which must come from one of
 * Runa's own sign-in clients (`AUTH_CLIENT_IDS`). A JWT access token must name
 * this API's audience (`GATEKEEPER_AUDIENCE`). The hosted Runa MCP server's
 * audience (`GATEKEEPER_MCP_AUDIENCE`) is accepted only on GraphQL requests
 * runa-mcp forwards with its service key. `GATEKEEPER_AUDIENCE_MODE=log` (the
 * default) still accepts a token refused only by these rules and logs it
 */
type GatekeeperVerifiers = {
  /** This API's audience and clients: the media routes, and GraphQL by default */
  api: AccessTokenVerifier;
  /**
   * This API's and the MCP server's audiences, always enforced: GraphQL JWTs
   * runa-mcp forwards with its service key, and the GraphQL audience floor in
   * log mode
   */
  mcp: AccessTokenVerifier;
  /** Whether the `api` verifier refuses or only logs a policy refusal */
  mode: AccessTokenMode;
};

/** Test overrides for the verifiers built from env */
type VerifierOverrides = Partial<
  Pick<
    AccessTokenVerifierConfig,
    | "authBaseUrl"
    | "clientIds"
    | "jwks"
    | "fetch"
    | "logger"
    | "mode"
    | "queryClient"
  >
>;

/**
 * Userinfo cache for user tokens, shared by the verifiers and the organization
 * claims reader (`createGetOrganizationClaimsFromCache`)
 */
const authQueryClient = createAuthQueryClient();

/**
 * Build the verifiers from env
 * @param overrides - Values that replace env and defaults (tests)
 * @throws {AuthenticationError} When AUTH_BASE_URL is not configured
 */
const createGatekeeperVerifiers = (
  overrides: VerifierOverrides = {},
): GatekeeperVerifiers => {
  const {
    authBaseUrl = AUTH_BASE_URL,
    clientIds = AUTH_CLIENT_IDS,
    mode: modeOverride,
    ...rest
  } = overrides;

  if (!authBaseUrl) {
    throw new AuthenticationError(
      "AUTH_BASE_URL is not configured",
      "AUTH_CONFIG_MISSING",
    );
  }

  const mode =
    modeOverride ??
    resolveAccessTokenMode(
      GATEKEEPER_AUDIENCE_MODE,
      "GATEKEEPER_AUDIENCE_MODE",
    );
  const shared = { authBaseUrl, queryClient: authQueryClient, ...rest };

  return {
    api: createAccessTokenVerifier({
      ...shared,
      audience: gatekeeperAudiences,
      clientIds,
      mode,
    }),
    // Only ever given JWTs, and always enforced. It names Runa's own clients
    // and the mode anyway, so an opaque token that ever reached it would be
    // held to the same clients as `api`, and so it logs no missing-client
    // error at boot when AUTH_CLIENT_IDS is set
    mcp: createAccessTokenVerifier({
      ...shared,
      audience: [...gatekeeperAudiences, ...gatekeeperMcpAudiences],
      clientIds,
      mode: "enforce",
    }),
    mode,
  };
};

let verifiers: GatekeeperVerifiers | undefined;

/**
 * The verifiers for this deployment, built on first use
 * @throws {AuthenticationError} When AUTH_BASE_URL is not configured
 */
const getGatekeeperVerifiers = (): GatekeeperVerifiers => {
  verifiers ??= createGatekeeperVerifiers();
  return verifiers;
};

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

export type { GatekeeperVerifiers };
export {
  authQueryClient,
  createGatekeeperVerifiers,
  getGatekeeperVerifiers,
  isRunaMcpRequest,
};
