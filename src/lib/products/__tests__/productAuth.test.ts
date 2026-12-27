import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import {
  authenticateProduct,
  parseProductServiceKeys,
  resolveMemberToken,
} from "lib/products/productAuth";
import { FIRST_PARTY_PRODUCTS } from "lib/products/registry";

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const KEY = "halcyon-product-key";
const keys = parseProductServiceKeys(JSON.stringify({ halcyon: sha256(KEY) }));
const halcyon = FIRST_PARTY_PRODUCTS.halcyon!;

describe("product service keys", () => {
  test("parses a hash per registered product", () => {
    expect([...keys.keys()]).toEqual(["halcyon"]);
  });

  test("drops unknown products, non-digests, and malformed JSON", () => {
    expect(
      parseProductServiceKeys(
        JSON.stringify({ intruder: sha256("x"), halcyon: KEY }),
      ).size,
    ).toBe(0);
    expect(parseProductServiceKeys("{not json").size).toBe(0);
    expect(parseProductServiceKeys("[]").size).toBe(0);
    expect(parseProductServiceKeys("").size).toBe(0);
    expect(parseProductServiceKeys(undefined).size).toBe(0);
  });

  test("the right key authenticates as its product", () => {
    expect(authenticateProduct(`Bearer ${KEY}`, keys)).toEqual({
      status: "ok",
      product: halcyon,
    });
  });

  test("a wrong key, the hash itself, or no bearer is refused", () => {
    for (const header of [
      "Bearer wrong-key",
      `Bearer ${sha256(KEY)}`,
      KEY,
      "",
      undefined,
    ]) {
      expect(authenticateProduct(header, keys)).toEqual({
        status: "unauthorized",
      });
    }
  });

  test("with no keys configured, every call is refused as unconfigured", () => {
    expect(authenticateProduct(`Bearer ${KEY}`, new Map())).toEqual({
      status: "unconfigured",
    });
  });
});

describe("relayed member tokens", () => {
  const verify = async (token: string) => {
    const claims: Record<string, { sub?: string; aud?: string | string[] }> = {
      halcyon: { sub: "member-1", aud: "https://api.halcyon.omni.dev" },
      "halcyon-slash": {
        sub: "member-1",
        aud: ["https://api.halcyon.omni.dev/", "other"],
      },
      runa: { sub: "member-1", aud: "https://mcp.runa.omni.dev" },
      none: { sub: "member-1" },
      nosub: { aud: "https://api.halcyon.omni.dev" },
    };
    const payload = claims[token];
    if (!payload) throw new Error("invalid signature");
    return payload;
  };

  test("a token issued to the product's API resolves to the member", async () => {
    expect(await resolveMemberToken("halcyon", halcyon, verify)).toBe(
      "member-1",
    );
    expect(await resolveMemberToken("halcyon-slash", halcyon, verify)).toBe(
      "member-1",
    );
  });

  test("a token for any other audience, or none, is refused", async () => {
    expect(await resolveMemberToken("runa", halcyon, verify)).toBeNull();
    expect(await resolveMemberToken("none", halcyon, verify)).toBeNull();
  });

  test("an invalid, subjectless, or missing token is refused", async () => {
    expect(await resolveMemberToken("forged", halcyon, verify)).toBeNull();
    expect(await resolveMemberToken("nosub", halcyon, verify)).toBeNull();
    expect(await resolveMemberToken(undefined, halcyon, verify)).toBeNull();
    expect(await resolveMemberToken("  ", halcyon, verify)).toBeNull();
  });
});
