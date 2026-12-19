import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";

import {
  AuthenticationError,
  createAuthQueryClient,
} from "@omnidotdev/providers/graphql";

import { createRunaTokenVerifier, isRunaMcpRequest } from "./accessToken";

const ISSUER = "https://identity.omni.dev";
const USERINFO = `${ISSUER}/oauth2/userinfo`;
const API = "https://api.runa.omni.dev";
const MCP = "https://mcp.runa.omni.dev";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** Sign a Gatekeeper-shaped JWT with the local test key */
const signJwt = (claims: Record<string, unknown>) => {
  const now = Math.floor(Date.now() / 1000);
  const input = `${encode({ alg: "EdDSA", kid: "test" })}.${encode({
    iss: ISSUER,
    sub: "user-1",
    iat: now,
    exp: now + 300,
    ...claims,
  })}`;
  return `${input}.${sign(null, Buffer.from(input), privateKey).toString("base64url")}`;
};

const accessToken = (aud: string | string[]) =>
  signJwt({ aud, azp: "client-1", scope: "openid profile email" });

/** A fake userinfo endpoint that records every call */
const userinfo = (status = 200) => {
  const calls: string[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    calls.push(String(new Headers(init?.headers).get("authorization")));
    return new Response(
      JSON.stringify({ sub: "user-1", email: "user@example.com" }),
      { status },
    );
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
};

const verifierWith = (enforce: boolean, fetchFn: typeof fetch) =>
  createRunaTokenVerifier({
    authBaseUrl: ISSUER,
    apiAudiences: [API],
    mcpAudiences: [MCP],
    enforce,
    queryClient: createAuthQueryClient(),
    jwks: async () => publicKey,
    fetch: fetchFn,
  });

/** Run a verification expected to fail and return its error code */
const refusal = async (promise: Promise<unknown>) => {
  const err = await promise.then(
    () => null,
    (error: unknown) => error,
  );
  expect(err).toBeInstanceOf(AuthenticationError);
  return (err as AuthenticationError).code;
};

let warn: ReturnType<typeof spyOn> | undefined;

afterEach(() => {
  warn?.mockRestore();
  warn = undefined;
});

describe("createRunaTokenVerifier (enforce)", () => {
  it("accepts a JWT minted for this API on both surfaces", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const token = accessToken([`${API}/`, USERINFO]);

    expect((await verifier.verify(token, { surface: "graphql" })).email).toBe(
      "user@example.com",
    );
    expect((await verifier.verify(token, { surface: "media" })).sub).toBe(
      "user-1",
    );
    expect(calls.length).toBe(1);
  });

  it("accepts an opaque token through userinfo", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);

    expect(
      (await verifier.verify("opaque-token", { surface: "graphql" })).sub,
    ).toBe("user-1");
    expect(calls).toEqual(["Bearer opaque-token"]);
  });

  it("refuses another API's JWT without calling userinfo", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const token = accessToken(["https://api.keystone.omni.dev", USERINFO]);

    for (const surface of ["graphql", "media"] as const) {
      expect(await refusal(verifier.verify(token, { surface }))).toBe(
        "INVALID_TOKEN_AUDIENCE",
      );
    }
    expect(calls.length).toBe(0);
  });

  it("refuses an MCP JWT sent directly, without calling userinfo", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const token = accessToken([`${MCP}/`, USERINFO]);

    for (const surface of ["graphql", "media"] as const) {
      expect(await refusal(verifier.verify(token, { surface }))).toBe(
        "INVALID_TOKEN_AUDIENCE",
      );
    }
    // The media routes never take the MCP channel
    expect(
      await refusal(verifier.verify(token, { surface: "media", viaMcp: true })),
    ).toBe("INVALID_TOKEN_AUDIENCE");
    expect(calls.length).toBe(0);
  });

  it("accepts an MCP JWT on GraphQL when runa-mcp forwards it", async () => {
    const { fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const token = accessToken([`${MCP}/`, USERINFO]);

    expect(
      (await verifier.verify(token, { surface: "graphql", viaMcp: true })).sub,
    ).toBe("user-1");
  });

  it("refuses another API's JWT even through the MCP channel", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const token = accessToken(["https://api.keystone.omni.dev", USERINFO]);

    expect(
      await refusal(
        verifier.verify(token, { surface: "graphql", viaMcp: true }),
      ),
    ).toBe("INVALID_TOKEN_AUDIENCE");
    expect(calls.length).toBe(0);
  });

  it("refuses a userinfo-only JWT without calling userinfo", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);

    expect(
      await refusal(
        verifier.verify(accessToken(USERINFO), { surface: "graphql" }),
      ),
    ).toBe("INVALID_TOKEN_AUDIENCE");
    expect(calls.length).toBe(0);
  });

  it("refuses an ID token", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const idToken = signJwt({ aud: "runa-client-id", nonce: "n" });

    expect(
      await refusal(verifier.verify(idToken, { surface: "graphql" })),
    ).toBe("INVALID_TOKEN_AUDIENCE");
    expect(calls.length).toBe(0);
  });

  it("refuses a JWT signed by another key", async () => {
    const { fetchFn } = userinfo();
    const verifier = verifierWith(true, fetchFn);
    const other = generateKeyPairSync("ed25519").privateKey;
    const [header, payload] = accessToken(API).split(".");
    const forged = `${header}.${payload}.${sign(null, Buffer.from(`${header}.${payload}`), other).toString("base64url")}`;

    expect(await refusal(verifier.verify(forged, { surface: "graphql" }))).toBe(
      "INVALID_TOKEN",
    );
  });

  it("reports a userinfo outage as unavailable, not a refusal", async () => {
    const { fetchFn } = userinfo(503);
    const verifier = verifierWith(true, fetchFn);

    expect(
      await refusal(verifier.verify("opaque-token", { surface: "media" })),
    ).toBe("USERINFO_UNAVAILABLE");
  });

  it("refuses a token userinfo rejects", async () => {
    const { fetchFn } = userinfo(401);
    const verifier = verifierWith(true, fetchFn);

    expect(
      await refusal(verifier.verify("opaque-token", { surface: "graphql" })),
    ).toBe("USERINFO_REJECTED");
  });
});

describe("createRunaTokenVerifier (log)", () => {
  it("accepts another API's JWT on the media routes and warns", async () => {
    warn = spyOn(console, "warn").mockImplementation(() => {});
    const { fetchFn } = userinfo();
    const verifier = verifierWith(false, fetchFn);
    const token = accessToken(["https://api.keystone.omni.dev", USERINFO]);

    expect((await verifier.verify(token, { surface: "media" })).sub).toBe(
      "user-1",
    );
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain("aud=https://api.keystone.omni.dev");
    expect(line).toContain("azp=client-1");
    expect(line).not.toContain(token);
  });

  it("accepts an MCP JWT sent directly to GraphQL and warns", async () => {
    warn = spyOn(console, "warn").mockImplementation(() => {});
    const { fetchFn } = userinfo();
    const verifier = verifierWith(false, fetchFn);

    expect(
      (
        await verifier.verify(accessToken([`${MCP}/`, USERINFO]), {
          surface: "graphql",
        })
      ).sub,
    ).toBe("user-1");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("still refuses another API's JWT on GraphQL, as before", async () => {
    const { calls, fetchFn } = userinfo();
    const verifier = verifierWith(false, fetchFn);
    const token = accessToken(["https://api.keystone.omni.dev", USERINFO]);

    expect(await refusal(verifier.verify(token, { surface: "graphql" }))).toBe(
      "INVALID_TOKEN_AUDIENCE",
    );
    expect(calls.length).toBe(0);
  });

  it("still refuses an ID token", async () => {
    const { fetchFn } = userinfo();
    const verifier = verifierWith(false, fetchFn);
    const idToken = signJwt({ aud: "runa-client-id", nonce: "n" });

    expect(await refusal(verifier.verify(idToken, { surface: "media" }))).toBe(
      "NOT_AN_ACCESS_TOKEN",
    );
  });
});

describe("isRunaMcpRequest", () => {
  it("matches only the configured key", () => {
    expect(isRunaMcpRequest("secret", "secret")).toBe(true);
    expect(isRunaMcpRequest("wrong", "secret")).toBe(false);
    expect(isRunaMcpRequest(null, "secret")).toBe(false);
  });

  it("matches nothing when no key is configured", () => {
    expect(isRunaMcpRequest("secret", undefined)).toBe(false);
    expect(isRunaMcpRequest("", "")).toBe(false);
  });
});
