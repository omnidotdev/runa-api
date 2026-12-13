/**
 * API token management + resolution service. Tokens are high-entropy random
 * strings (`runa_...`); only their SHA-256 hash is stored, so the plaintext is
 * recoverable only at creation. `resolveApiToken` is what the auth path will use
 * to turn a bearer token into a principal (built + tested now so wiring it in
 * later is a small, verified change); it returns null for unknown or revoked
 * tokens and records last use.
 */

import { createHash, randomBytes } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import { checkPermission } from "lib/authz";
import { dbPool } from "lib/db/db";
import { apiToken } from "lib/db/schema";
import { invalidScopes } from "lib/tokens/scopes";

import type { SQL } from "drizzle-orm";
import type { SelectApiToken } from "lib/db/schema";

const TOKEN_PREFIX = "runa_";

const hashToken = (plaintext: string): string =>
  createHash("sha256").update(plaintext).digest("hex");

/** Secret-less view of a token (safe to return/list). */
interface ApiTokenInfo {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
}

const toInfo = (row: SelectApiToken): ApiTokenInfo => ({
  id: row.id,
  name: row.name,
  scopes: row.scopes,
  createdAt: row.createdAt,
  lastUsedAt: row.lastUsedAt,
  revoked: row.revokedAt !== null,
});

/** A resolved principal: what a valid bearer token authorizes. */
export interface ResolvedApiToken {
  tokenId: string;
  organizationId: string;
  scopes: string[];
  createdBy: string;
}

/** Create a token; stores only its hash and returns the plaintext once. */
export const createApiToken = async (params: {
  organizationId: string;
  name: string;
  scopes: string[];
  createdBy: string;
}): Promise<{ token: ApiTokenInfo; secret: string }> => {
  // reject unknown scopes so a token never stores an unenforceable grant
  const invalid = invalidScopes(params.scopes);
  if (invalid.length > 0) {
    throw new Error(`Unknown scope(s): ${invalid.join(", ")}`);
  }

  const secret = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const [row] = await dbPool
    .insert(apiToken)
    .values({
      organizationId: params.organizationId,
      name: params.name,
      tokenHash: hashToken(secret),
      scopes: params.scopes,
      createdBy: params.createdBy,
    })
    .returning();
  return { token: toInfo(row!), secret };
};

/** Resolve the owning organization of a token (for the authz check). */
export const apiTokenOrganizationId = async (
  id: string,
): Promise<string | null> => {
  const [row] = await dbPool
    .select({ organizationId: apiToken.organizationId })
    .from(apiToken)
    .where(eq(apiToken.id, id));
  return row?.organizationId ?? null;
};

/** Revoke a token (org-scoped). Returns whether a live token was revoked. */
export const revokeApiToken = async (
  id: string,
  organizationId: string,
): Promise<boolean> => {
  const rows = await dbPool
    .update(apiToken)
    .set({ revokedAt: new Date().toISOString() })
    .where(
      and(
        eq(apiToken.id, id),
        eq(apiToken.organizationId, organizationId),
        isNull(apiToken.revokedAt),
      ),
    )
    .returning({ id: apiToken.id });
  return rows.length > 0;
};

/**
 * Revoke every live token matching a filter. Identity events call these so a
 * token stops working as soon as the access it was issued under ends; the
 * membership check in `resolveActiveApiToken` covers any event that is missed
 */
const revokeWhere = async (...conditions: SQL[]): Promise<number> => {
  const rows = await dbPool
    .update(apiToken)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(...conditions, isNull(apiToken.revokedAt)))
    .returning({ id: apiToken.id });
  return rows.length;
};

/** Revoke the tokens a member created in a workspace they were removed from */
export const revokeMemberApiTokens = (
  organizationId: string,
  createdBy: string,
): Promise<number> =>
  revokeWhere(
    eq(apiToken.organizationId, organizationId),
    eq(apiToken.createdBy, createdBy),
  );

/** Revoke every token of a deleted workspace */
export const revokeOrganizationApiTokens = (
  organizationId: string,
): Promise<number> => revokeWhere(eq(apiToken.organizationId, organizationId));

/** Revoke every token a deleted user created, in any workspace */
export const revokeUserApiTokens = (createdBy: string): Promise<number> =>
  revokeWhere(eq(apiToken.createdBy, createdBy));

/** List a workspace's tokens (secret-less). */
export const listApiTokens = async (
  organizationId: string,
): Promise<ApiTokenInfo[]> => {
  const rows = await dbPool
    .select()
    .from(apiToken)
    .where(eq(apiToken.organizationId, organizationId));
  return rows.map(toInfo);
};

/**
 * Turn a bearer token into a principal, or null if it is not a Runa token, is
 * unknown, or is revoked. Records last use. It does NOT itself grant access:
 * requests go through `resolveActiveApiToken`, and the caller enforces scopes.
 */
export const resolveApiToken = async (
  plaintext: string,
): Promise<ResolvedApiToken | null> => {
  if (!plaintext.startsWith(TOKEN_PREFIX)) return null;
  const [row] = await dbPool
    .select()
    .from(apiToken)
    .where(
      and(
        eq(apiToken.tokenHash, hashToken(plaintext)),
        isNull(apiToken.revokedAt),
      ),
    );
  if (!row) return null;
  // best-effort last-use timestamp; never block auth on it
  dbPool
    .update(apiToken)
    .set({ lastUsedAt: new Date().toISOString() })
    .where(eq(apiToken.id, row.id))
    .catch(() => undefined);
  return {
    tokenId: row.id,
    organizationId: row.organizationId,
    scopes: row.scopes,
    createdBy: row.createdBy,
  };
};

/**
 * Resolve a bearer token to the principal a request may act as, or null. On top
 * of `resolveApiToken`, the token's creator must still be a member of the
 * token's workspace, so a token never outlives the access of the person who
 * issued it, even when a revocation event is missed. An authorization service
 * that cannot answer fails closed (the request stays anonymous)
 */
export const resolveActiveApiToken = async (
  plaintext: string,
): Promise<ResolvedApiToken | null> => {
  const principal = await resolveApiToken(plaintext);
  if (!principal) return null;

  const isMember = await checkPermission(
    principal.createdBy,
    "organization",
    principal.organizationId,
    "member",
    plaintext,
  ).catch((err) => {
    console.error("[ApiToken] Membership check failed:", err);
    return false;
  });

  return isMember ? principal : null;
};
