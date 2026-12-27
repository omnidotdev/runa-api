import { describe, expect, test } from "bun:test";

import { assertAllowedWebhookUrl, splitWebhookCredentials } from "./ssrfGuard";

describe("assertAllowedWebhookUrl", () => {
  test("accepts https (and http) to a public host on any port", () => {
    for (const url of [
      "https://hooks.example.com/x",
      "http://example.com:8080/y",
      "https://8.8.8.8/hook",
      "https://172.32.0.1/hook", // just outside 172.16/12
    ])
      expect(() => assertAllowedWebhookUrl(url)).not.toThrow();
  });

  test("accepts basic auth credentials in the URL", () => {
    expect(() =>
      assertAllowedWebhookUrl("https://user:token@hooks.example.com/x"),
    ).not.toThrow();
  });

  test("rejects non-http(s) schemes", () => {
    expect(() => assertAllowedWebhookUrl("ftp://example.com")).toThrow(
      "Webhook URL must be http(s), got ftp:",
    );
    expect(() => assertAllowedWebhookUrl("file:///etc/passwd")).toThrow(
      "Webhook URL must be http(s)",
    );
  });

  test("rejects loopback, private, link-local and metadata targets", () => {
    for (const url of [
      "http://localhost/hook",
      "http://127.0.0.1/hook",
      "http://127.1.2.3/hook",
      "http://0.0.0.0/hook",
      "http://[::1]/hook",
      "http://10.0.0.5/hook",
      "http://192.168.1.1/hook",
      "http://172.16.0.1/hook",
      "http://172.31.255.1/hook",
      "http://100.64.0.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "http://[fd00::1]/hook",
      "http://[fe80::1]/hook",
      "http://[::ffff:127.0.0.1]/hook",
    ])
      expect(() => assertAllowedWebhookUrl(url)).toThrow(
        "Webhook URL host is not allowed",
      );
  });

  test("rejects internal-only hostnames", () => {
    for (const url of [
      "http://db.internal/hook",
      "http://service.local/hook",
      "http://runa-api/hook",
      "http://runa-api.default.svc.cluster.local/hook",
    ])
      expect(() => assertAllowedWebhookUrl(url)).toThrow(
        "Webhook URL host is not allowed",
      );
  });

  test("rejects a malformed url", () => {
    expect(() => assertAllowedWebhookUrl("not a url")).toThrow(
      "Webhook URL is not a valid URL",
    );
  });
});

describe("splitWebhookCredentials", () => {
  test("leaves a URL without credentials alone", () => {
    expect(splitWebhookCredentials("https://hooks.example.com/x")).toEqual({
      url: "https://hooks.example.com/x",
    });
  });

  test("moves user info into a Basic Authorization header", () => {
    expect(
      splitWebhookCredentials("https://us%40er:p%3Ass@hooks.example.com/x"),
    ).toEqual({
      url: "https://hooks.example.com/x",
      authorization: `Basic ${Buffer.from("us@er:p:ss").toString("base64")}`,
    });
  });
});
