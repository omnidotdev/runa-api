/**
 * Gatekeeper token audience and client checks on Runa's GraphQL API and media
 * routes, against a local key set and a fake userinfo endpoint
 */

import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";

import {
  ACCESS_TOKEN_ERROR,
  AuthenticationError,
  createAuthQueryClient,
} from "@omnidotdev/providers/graphql";

import { createGatekeeperVerifiers } from "lib/auth/verifiers";
import { verifyGraphqlAccessToken } from "lib/graphql/plugins/authentication.plugin";
import { resolveSubject } from "lib/media/util";

import type { AccessTokenMode } from "@omnidotdev/providers/graphql";

const ISSUER = "https://identity.omni.dev";
const USERINFO = `${ISSUER}/oauth2/userinfo`;
const API = "https://api.runa.omni.dev";
const MCP = "https://mcp.runa.omni.dev";
const RUNA_CLIENT = "runa-app-client";
const MCP_KEY = "runa-mcp-test-key";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");

/**
 * An RS256 key the test key set also serves, so a token signed with it is
 * refused for its algorithm rather than for an unknown key
 */
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });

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

const accessToken = (aud: string) =>
  signJwt({ aud: [aud, USERINFO], azp: "some-client", scope: "openid email" });

const OWN_JWT = accessToken(API);
const MCP_JWT = accessToken(MCP);
const FOREIGN_JWT = accessToken("https://api.keystone.omni.dev");
const ID_TOKEN = signJwt({ aud: RUNA_CLIENT, azp: RUNA_CLIENT });
const OWN_OPAQUE = "opaque-from-runa";
const FOREIGN_OPAQUE = "opaque-from-another-client";

/** A fake userinfo endpoint that knows each test token's issuing client */
const userinfo = (status = 200) => {
  const calls: string[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    const authorization = String(
      new Headers(init?.headers).get("authorization"),
    );
    calls.push(authorization);
    const azp = authorization.endsWith(OWN_OPAQUE)
      ? RUNA_CLIENT
      : authorization.endsWith(FOREIGN_OPAQUE)
        ? "another-client"
        : "some-client";
    return new Response(
      JSON.stringify({ sub: "user-1", email: "user@example.com", azp }),
      { status },
    );
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
};

/**
 * Verifiers for a mode, plus the policy warnings and boot errors they log.
 * `clientIds` defaults to Runa's own client
 */
const setup = (
  mode: AccessTokenMode,
  status = 200,
  clientIds: string = RUNA_CLIENT,
) => {
  const { calls, fetchFn } = userinfo(status);
  const warnings: string[] = [];
  const errors: string[] = [];
  const verifiers = createGatekeeperVerifiers({
    authBaseUrl: ISSUER,
    clientIds,
    mode,
    queryClient: createAuthQueryClient(),
    jwks: async ({ alg }: { alg?: string }) =>
      alg === "RS256" ? rsa.publicKey : publicKey,
    fetch: fetchFn,
    logger: {
      info: () => {},
      warn: (message: string) => warnings.push(message),
      error: (message: string) => errors.push(message),
    },
  });
  return { calls, errors, verifiers, warnings };
};

const request = (mcpKey?: string) =>
  new Request("http://runa-api/graphql", {
    method: "POST",
    headers: mcpKey ? { "x-runa-mcp-key": mcpKey } : {},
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

const bearer = (token: string) => `Bearer ${token}`;

beforeEach(() => {
  process.env.RUNA_MCP_SERVICE_KEY = MCP_KEY;
});

afterEach(() => {
  delete process.env.RUNA_MCP_SERVICE_KEY;
});

describe("GraphQL", () => {
  for (const mode of ["log", "enforce"] as const) {
    describe(`${mode} mode`, () => {
      it("accepts a JWT minted for this API without a warning", async () => {
        const { verifiers, warnings } = setup(mode);

        const claims = await verifyGraphqlAccessToken(
          OWN_JWT,
          request(),
          verifiers,
        );

        expect(claims.sub).toBe("user-1");
        expect(warnings).toEqual([]);
      });

      it("accepts an MCP JWT forwarded with runa-mcp's service key", async () => {
        const { verifiers, warnings } = setup(mode);

        const claims = await verifyGraphqlAccessToken(
          MCP_JWT,
          request(MCP_KEY),
          verifiers,
        );

        expect(claims.sub).toBe("user-1");
        expect(warnings).toEqual([]);
      });

      it("refuses another API's JWT, as it did before the audience check", async () => {
        const { calls, verifiers } = setup(mode);

        for (const key of [undefined, MCP_KEY]) {
          expect(
            await refusal(
              verifyGraphqlAccessToken(FOREIGN_JWT, request(key), verifiers),
            ),
          ).toBe(ACCESS_TOKEN_ERROR.invalidAudience);
        }
        expect(calls).toEqual([]);
      });

      it("refuses an ID token", async () => {
        const { verifiers } = setup(mode);

        expect(
          await refusal(
            verifyGraphqlAccessToken(ID_TOKEN, request(), verifiers),
          ),
        ).toBe(ACCESS_TOKEN_ERROR.invalidAudience);
      });

      it("accepts an opaque token from Runa's own client", async () => {
        const { verifiers, warnings } = setup(mode);

        const claims = await verifyGraphqlAccessToken(
          OWN_OPAQUE,
          request(),
          verifiers,
        );

        expect(claims.sub).toBe("user-1");
        expect(warnings).toEqual([]);
      });

      it("accepts an opaque token from Runa's own client sent with runa-mcp's service key", async () => {
        const { verifiers, warnings } = setup(mode);

        const claims = await verifyGraphqlAccessToken(
          OWN_OPAQUE,
          request(MCP_KEY),
          verifiers,
        );

        expect(claims.sub).toBe("user-1");
        expect(warnings).toEqual([]);
      });

      it("logs no missing client ids error at boot when AUTH_CLIENT_IDS is set", () => {
        expect(setup(mode).errors).toEqual([]);
      });

      it("refuses a JWT signed with an algorithm other than EdDSA, with or without runa-mcp's service key", async () => {
        const { verifiers } = setup(mode);
        const input = `${encode({ alg: "RS256", kid: "rsa" })}.${encode({
          iss: ISSUER,
          sub: "user-1",
          aud: [API, USERINFO],
          azp: "some-client",
          scope: "openid email",
          exp: Math.floor(Date.now() / 1000) + 300,
        })}`;
        const rs256 = `${input}.${sign("sha256", Buffer.from(input), rsa.privateKey).toString("base64url")}`;

        for (const key of [undefined, MCP_KEY]) {
          expect(
            await refusal(
              verifyGraphqlAccessToken(rs256, request(key), verifiers),
            ),
          ).toBe(ACCESS_TOKEN_ERROR.invalidToken);
        }
      });
    });
  }

  it("log mode: accepts an MCP JWT sent without the key and logs it", async () => {
    const { calls, verifiers, warnings } = setup("log");

    for (const key of [undefined, "wrong-key"]) {
      const claims = await verifyGraphqlAccessToken(
        MCP_JWT,
        request(key),
        verifiers,
      );
      expect(claims.sub).toBe("user-1");
    }

    expect(warnings).toEqual([
      `[auth] ${ACCESS_TOKEN_ERROR.invalidAudience} (log mode, accepted): aud=${MCP},${USERINFO} azp=some-client`,
    ]);
    // Userinfo is asked once and cached for both checks
    expect(calls.length).toBe(1);
  });

  it("enforce mode: refuses an MCP JWT sent without the key", async () => {
    const { calls, verifiers } = setup("enforce");

    for (const key of [undefined, "wrong-key"]) {
      expect(
        await refusal(
          verifyGraphqlAccessToken(MCP_JWT, request(key), verifiers),
        ),
      ).toBe(ACCESS_TOKEN_ERROR.invalidAudience);
    }
    expect(calls).toEqual([]);
  });

  it("refuses an MCP JWT sent with a key when runa-api has none set", async () => {
    delete process.env.RUNA_MCP_SERVICE_KEY;
    const { verifiers } = setup("enforce");

    expect(
      await refusal(
        verifyGraphqlAccessToken(MCP_JWT, request(MCP_KEY), verifiers),
      ),
    ).toBe(ACCESS_TOKEN_ERROR.invalidAudience);
  });

  it("log mode: accepts an opaque token from another client and logs it", async () => {
    const { verifiers, warnings } = setup("log");

    const claims = await verifyGraphqlAccessToken(
      FOREIGN_OPAQUE,
      request(),
      verifiers,
    );

    expect(claims.sub).toBe("user-1");
    expect(warnings).toEqual([
      `[auth] ${ACCESS_TOKEN_ERROR.invalidClient} (log mode, accepted): aud=- azp=another-client`,
    ]);
  });

  it("enforce mode: refuses an opaque token from another client", async () => {
    const { verifiers } = setup("enforce");

    expect(
      await refusal(
        verifyGraphqlAccessToken(FOREIGN_OPAQUE, request(), verifiers),
      ),
    ).toBe(ACCESS_TOKEN_ERROR.invalidClient);
  });

  it("enforce mode: refuses every opaque token when AUTH_CLIENT_IDS is unset, and says so at boot", async () => {
    const { calls, errors, verifiers } = setup("enforce", 200, "");

    for (const key of [undefined, MCP_KEY]) {
      expect(
        await refusal(
          verifyGraphqlAccessToken(OWN_OPAQUE, request(key), verifiers),
        ),
      ).toBe(ACCESS_TOKEN_ERROR.invalidClient);
    }
    expect(calls).toEqual([]);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((line) => line.includes("AUTH_CLIENT_IDS"))).toBe(true);
  });

  it("log mode: accepts an opaque token from any client when AUTH_CLIENT_IDS is unset and logs it", async () => {
    const { verifiers, warnings } = setup("log", 200, "");

    const claims = await verifyGraphqlAccessToken(
      FOREIGN_OPAQUE,
      request(),
      verifiers,
    );

    expect(claims.sub).toBe("user-1");
    expect(warnings).toContain(
      `[auth] ${ACCESS_TOKEN_ERROR.invalidClient} (log mode, accepted): aud=- azp=another-client`,
    );
  });

  it("reports a userinfo outage as unavailable, never as claims", async () => {
    const { verifiers } = setup("log", 503);

    for (const token of [OWN_JWT, OWN_OPAQUE]) {
      expect(
        await refusal(verifyGraphqlAccessToken(token, request(), verifiers)),
      ).toBe(ACCESS_TOKEN_ERROR.userinfoUnavailable);
    }
  });
});

describe("media routes", () => {
  it("resolve the subject of this API's JWT and Runa's opaque token", async () => {
    for (const mode of ["log", "enforce"] as const) {
      const { verifiers, warnings } = setup(mode);

      for (const token of [OWN_JWT, OWN_OPAQUE]) {
        expect(await resolveSubject(bearer(token), verifiers)).toEqual({
          sub: "user-1",
          token,
        });
      }
      expect(warnings).toEqual([]);
    }
  });

  it("log mode: accept another API's, the MCP server's and another client's tokens and log them", async () => {
    const { verifiers, warnings } = setup("log");

    for (const token of [FOREIGN_JWT, MCP_JWT, FOREIGN_OPAQUE]) {
      expect((await resolveSubject(bearer(token), verifiers)).sub).toBe(
        "user-1",
      );
    }
    expect(warnings.length).toBe(3);
  });

  it("enforce mode: refuse another API's, the MCP server's and another client's tokens and an ID token", async () => {
    const { verifiers } = setup("enforce");

    for (const token of [FOREIGN_JWT, MCP_JWT, FOREIGN_OPAQUE, ID_TOKEN]) {
      expect(await resolveSubject(bearer(token), verifiers)).toEqual({
        sub: null,
        token,
      });
    }
  });

  it("answer a userinfo outage as unavailable, never as signed out (401)", async () => {
    const { verifiers } = setup("log", 503);
    const error = spyOn(console, "error").mockImplementation(() => {});

    try {
      await expect(
        resolveSubject(bearer(OWN_OPAQUE), verifiers),
      ).rejects.toMatchObject({
        code: 503,
        response: {
          error: "We couldn't confirm your session. Try again in a moment.",
        },
      });
    } finally {
      error.mockRestore();
    }
  });
});

describe("createGatekeeperVerifiers", () => {
  it("uses log mode when GATEKEEPER_AUDIENCE_MODE is unset", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { mode } = createGatekeeperVerifiers({
        authBaseUrl: ISSUER,
        logger: { info: () => {}, warn: () => {} },
      });

      expect(mode).toBe("log");
      expect(String(warn.mock.calls[0]?.[0])).toContain(
        "GATEKEEPER_AUDIENCE_MODE not set",
      );
    } finally {
      warn.mockRestore();
    }
  });
});
