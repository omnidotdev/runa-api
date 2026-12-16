/**
 * SSRF guard for outbound webhooks, through the shared guard
 * (`@omnidotdev/providers/net`). A webhook endpoint URL is attacker-chosen, so
 * delivering to it is a server-side request forgery vector: an endpoint of
 * `http://169.254.169.254/...` or `http://10.0.0.5/...` would make Runa's
 * servers fetch internal or cloud metadata resources.
 *
 * Registration checks the URL statically (scheme, credentials, local and
 * cluster names, IP literals). Delivery sends through `safeFetch`, which also
 * resolves the host, requires every address to be public, and connects to the
 * checked address itself, so a second DNS answer cannot swap in a private one
 * (DNS rebinding)
 */

import { SafeFetchError, checkUrl } from "@omnidotdev/providers/net";

import type { UrlPolicy } from "@omnidotdev/providers/net";

/** http or https on any port; an IP literal is judged by its address */
export const WEBHOOK_URL_POLICY: UrlPolicy = {
  requireHttps: false,
  allowedPorts: "any",
  allowIpLiterals: true,
};

/**
 * Split a webhook URL's user info into a Basic Authorization header, the way
 * an endpoint protected by basic auth expects it, leaving a URL without
 * credentials for the guard
 * @param url - The webhook URL as registered.
 * @returns The URL without user info, and the header when there was any.
 */
export const splitWebhookCredentials = (
  url: string,
): { url: string; authorization?: string } => {
  const parsed = new URL(url);

  if (!parsed.username && !parsed.password) return { url };

  const user = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  parsed.username = "";
  parsed.password = "";

  return {
    url: parsed.toString(),
    authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`,
  };
};

/**
 * Throw unless `url` is a well-formed http(s) URL to a public host. Use when a
 * user registers or updates a webhook endpoint.
 */
export const assertAllowedWebhookUrl = (url: string): void => {
  let parsed: URL;
  try {
    parsed = new URL(splitWebhookCredentials(url).url);
  } catch {
    throw new Error("Webhook URL is not a valid URL");
  }

  try {
    checkUrl(parsed, WEBHOOK_URL_POLICY);
  } catch (err) {
    if (!(err instanceof SafeFetchError)) throw err;
    if (err.code === "scheme_not_allowed")
      throw new Error(`Webhook URL must be http(s), got ${parsed.protocol}`);
    if (err.code === "blocked_host" || err.code === "blocked_address")
      throw new Error("Webhook URL host is not allowed");
    throw new Error("Webhook URL is not a valid URL");
  }
};
