import { afterAll, beforeAll, describe, expect, test } from "bun:test";

/**
 * The server itself, started as it runs, with a failing GraphQL field added (see
 * failingField.ts): the log says what a masked error is, never its message
 */

describe("the server", () => {
  let server: Bun.Subprocess<"ignore", "pipe", "pipe">;
  let baseUrl: string;
  let log = "";

  const collect = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    for await (const chunk of stream)
      log += decoder.decode(chunk, { stream: true });
  };

  beforeAll(async () => {
    server = Bun.spawn(
      [
        process.execPath,
        "--preload",
        "./src/__tests__/util/reachableDatabase.ts",
        "--preload",
        "./src/__tests__/util/failingField.ts",
        "src/server.ts",
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: "test",
          DATABASE_URL: "postgres://127.0.0.1:1/none",
          CORS_ALLOWED_ORIGINS: "https://app.test",
          AUTHZ_API_URL: "",
          PORT: "0",
        },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    void collect(server.stdout);
    void collect(server.stderr);

    for (;;) {
      const url = /running at (http:\/\/[^\s/]+)/.exec(log)?.[1];
      if (url) {
        baseUrl = url;
        return;
      }
      if (server.exitCode !== null) throw new Error(`Server exited: ${log}`);
      await Bun.sleep(50);
    }
  }, 60_000);

  afterAll(async () => {
    server?.kill("SIGKILL");
    await server?.exited;
  });

  test("logs a masked GraphQL error without its message", async () => {
    const response = await fetch(`${baseUrl}/graphql`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "{ testFails }" }),
    });
    const body = await response.text();

    expect(body).toContain("Unexpected error.");
    expect(body).not.toMatch(/private|secret-token/i);

    while (!log.includes("failingField.ts")) await Bun.sleep(10);
    expect(log).not.toMatch(/private|secret-token|failed query/i);
  });
});
