import { createHash, timingSafeEqual } from "node:crypto";

import { firstPartyProduct } from "lib/products/registry";

import type { FirstPartyProduct } from "lib/products/registry";

/** Outcome of authenticating a product's bearer key */
export type ProductAuthResult =
  | { status: "ok"; product: FirstPartyProduct }
  | { status: "unauthorized" }
  | { status: "unconfigured" };

const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * Parse `PRODUCT_SERVICE_KEYS` (`{ "<product>": "<sha256 hex>" }`) into a map
 * of registered product to key digest. An entry for an unknown product, or
 * whose value is not a SHA-256 hex digest, is dropped; malformed JSON yields
 * an empty map, so a bad value refuses every call rather than opening any
 */
export const parseProductServiceKeys = (
  raw: string | null | undefined,
): Map<string, Buffer> => {
  const keys = new Map<string, Buffer>();
  if (!raw?.trim()) return keys;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error("[products] PRODUCT_SERVICE_KEYS is not valid JSON");
    return keys;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    console.error("[products] PRODUCT_SERVICE_KEYS must be a JSON object");
    return keys;
  }

  for (const [product, digest] of Object.entries(parsed)) {
    if (!firstPartyProduct(product)) {
      console.error(
        `[products] PRODUCT_SERVICE_KEYS names an unknown product: ${product}`,
      );
      continue;
    }
    const hex = typeof digest === "string" ? digest.trim().toLowerCase() : "";
    if (!SHA256_HEX.test(hex)) {
      console.error(
        `[products] PRODUCT_SERVICE_KEYS entry for ${product} is not a SHA-256 hex digest`,
      );
      continue;
    }
    keys.set(product, Buffer.from(hex, "hex"));
  }

  return keys;
};

/**
 * Authenticate `Authorization: Bearer <key>` as a first-party product. The
 * presented key is hashed and compared in constant time with every configured
 * digest, so which product (or how much of a key) matched does not leak
 * through timing. A user session, JWT, or workspace API token never matches
 */
export const authenticateProduct = (
  authorization: string | null | undefined,
  keys: Map<string, Buffer>,
): ProductAuthResult => {
  if (keys.size === 0) return { status: "unconfigured" };

  const presented = /^Bearer (\S+)$/.exec(authorization?.trim() ?? "")?.[1];
  if (!presented) return { status: "unauthorized" };

  const digest = createHash("sha256").update(presented).digest();
  let matched: FirstPartyProduct | null = null;
  for (const [product, expected] of keys) {
    if (timingSafeEqual(digest, expected) && !matched) {
      matched = firstPartyProduct(product);
    }
  }

  return matched
    ? { status: "ok", product: matched }
    : { status: "unauthorized" };
};

/** Verifies a Gatekeeper JWT's signature, issuer, and expiry */
export type VerifyJwt = (token: string) => Promise<{
  sub?: string;
  aud?: string | string[];
}>;

/**
 * Resolve the member a product relays in `X-Runa-Member-Token`: a Gatekeeper
 * JWT whose audience is the product's own declared audience. Returns the
 * member's Gatekeeper id, or null when the token is missing, invalid, expired,
 * or minted for any other audience (fails closed)
 */
export const resolveMemberToken = async (
  token: string | null | undefined,
  product: FirstPartyProduct,
  verify: VerifyJwt,
): Promise<string | null> => {
  if (!token?.trim()) return null;

  const payload = await verify(token.trim()).catch(() => null);
  if (!payload?.sub) return null;

  const audiences = (Array.isArray(payload.aud) ? payload.aud : [payload.aud])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.replace(/\/+$/, ""));
  const expected = product.memberTokenAudience.replace(/\/+$/, "");

  return audiences.includes(expected) ? payload.sub : null;
};
