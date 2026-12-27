import { createHash } from "node:crypto";

import { safeFetch } from "@omnidotdev/providers/net";

import { parseMetadata } from "./parseMetadata";

import type { SafeFetchOptions } from "@omnidotdev/providers/net";

const TIMEOUT_MS = 5000;
const MAX_HTML_BYTES = 1_000_000;
const MAX_FAVICON_BYTES = 50_000;
const MAX_REDIRECTS = 6;
// Re-fetch a cached unfurl after this long (short for failures, so a transient
// error or a site fix is retried soon rather than stuck for a week)
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ERROR_TTL_MS = 60 * 60 * 1000;

const USER_AGENT = "RunaLinkPreview/1.0 (+https://runa.omni.dev)";

/** Minimal pg pool surface (node-postgres Pool satisfies this). */
interface PoolLike {
  query: (
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

interface UnfurlResult {
  url: string;
  status: "ok" | "error";
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  faviconDataUri: string | null;
}

/** Parse an http(s) URL, returning the URL object or null for anything else. */
export const parseHttpUrl = (value: string): URL | null => {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
};

/**
 * Link fetches go through the shared SSRF guard: every hop's host is resolved
 * and must be public, and the request goes to the checked address itself
 */
const LINK_FETCH: SafeFetchOptions = {
  requireHttps: false,
  allowedPorts: "any",
  allowIpLiterals: true,
  maxRedirects: MAX_REDIRECTS,
  timeoutMs: TIMEOUT_MS,
  requireOk: true,
};

/** Fetch a favicon and encode it as a size-capped data URI, or null on failure. */
const fetchFaviconDataUri = async (href: string): Promise<string | null> => {
  try {
    const { body, contentType } = await safeFetch(href, {
      ...LINK_FETCH,
      headers: { accept: "image/*", "user-agent": USER_AGENT },
      maxBytes: MAX_FAVICON_BYTES,
      contentTypes: ["image/*"],
    });
    if (!body.byteLength) return null;
    const base64 = Buffer.from(body).toString("base64");
    return `data:${contentType};base64,${base64}`;
  } catch {
    return null;
  }
};

/**
 * Ordered favicon URLs to try for a site, best-first. A same-host declared
 * `<link rel=icon>` wins; otherwise the origin's `/favicon.ico`, then the same
 * path on the toggled www/apex host. The host toggle matters because some sites
 * serve a real icon on only one of the two: e.g. linkedin.com/favicon.ico
 * returns an HTML wall while www.linkedin.com/favicon.ico is the actual icon, so
 * an apex-stored link would otherwise resolve to no favicon. Each candidate is
 * still content-type validated by `fetchFaviconDataUri`, so an HTML response is
 * rejected and the next candidate is tried.
 */
export const faviconCandidates = (
  origin: string | null,
  declaredFavicon: string | null,
  sameHostDeclared: boolean,
): string[] => {
  const candidates: string[] = [];

  if (sameHostDeclared && declaredFavicon) candidates.push(declaredFavicon);

  if (origin) {
    candidates.push(`${origin}/favicon.ico`);
    try {
      const { protocol, hostname } = new URL(origin);
      const toggledHost = hostname.startsWith("www.")
        ? hostname.slice(4)
        : `www.${hostname}`;
      candidates.push(`${protocol}//${toggledHost}/favicon.ico`);
    } catch {
      // origin is not a valid URL - skip the host toggle
    }
  }

  return [...new Set(candidates)];
};

/**
 * Fetch preview metadata for a URL. The page fetch is best-effort: auth-walled or
 * redirect-heavy pages (e.g. a Google Doc, which bounces through sign-in) fail to
 * yield title/description, but we still fetch the site's `/favicon.ico` from the
 * ORIGINAL origin so the link at least carries its icon. Never throws
 */
const fetchUnfurl = async (rawUrl: string): Promise<UnfurlResult> => {
  const parsed = parseHttpUrl(rawUrl);
  const origin = parsed ? parsed.origin : null;

  let title: string | null = null;
  let description: string | null = null;
  let imageUrl: string | null = null;
  let declaredFavicon: string | null = null;
  let sameHostDeclared = false;

  try {
    const page = await safeFetch(rawUrl, {
      ...LINK_FETCH,
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": USER_AGENT,
      },
      maxBytes: MAX_HTML_BYTES,
      // the head carries the metadata, so a long page is read in part
      truncate: true,
    });
    const { url } = page;
    if (page.contentType === "text/html") {
      const meta = parseMetadata(page.text(), url.toString());
      title = meta.title;
      description = meta.description;
      imageUrl = meta.imageUrl;
      declaredFavicon = meta.faviconHref;
      // Only trust the declared favicon if the page didn't redirect to another
      // host (otherwise it's the sign-in page's icon, not the link's site)
      sameHostDeclared = url.hostname === parsed?.hostname;
    }
  } catch {
    // page unreachable/auth-walled - fall through to the origin favicon
  }

  // Try each candidate in order and keep the first that yields a real image
  let faviconDataUri: string | null = null;
  for (const candidate of faviconCandidates(
    origin,
    declaredFavicon,
    sameHostDeclared,
  )) {
    faviconDataUri = await fetchFaviconDataUri(candidate);
    if (faviconDataUri) break;
  }

  return {
    url: rawUrl,
    status: title || faviconDataUri ? "ok" : "error",
    title,
    description,
    imageUrl,
    faviconDataUri,
  };
};

const hashUrl = (url: string) => createHash("sha256").update(url).digest("hex");

const rowToResult = (row: Record<string, unknown>): UnfurlResult => ({
  url: row.url as string,
  status: (row.status as "ok" | "error") ?? "error",
  title: (row.title as string | null) ?? null,
  description: (row.description as string | null) ?? null,
  imageUrl: (row.image_url as string | null) ?? null,
  faviconDataUri: (row.favicon_data_uri as string | null) ?? null,
});

/**
 * Return cached preview metadata for a URL, fetching and caching it on a miss or
 * when the cached row is older than the TTL. Only http(s) URLs are accepted; a
 * failed fetch is cached as a negative ("error") result so we don't hammer a
 * broken URL on every render
 */
export const getOrCreateUnfurl = async (
  pool: PoolLike,
  rawUrl: string,
): Promise<UnfurlResult> => {
  const parsed = parseHttpUrl(rawUrl);
  if (!parsed) throw new Error("Invalid URL");
  const url = parsed.toString();
  const urlHash = hashUrl(url);

  const cached = await pool.query(
    `SELECT url, status, title, description, image_url, favicon_data_uri, fetched_at
     FROM link_unfurl WHERE url_hash = $1`,
    [urlHash],
  );
  const existing = cached.rows[0];
  if (existing) {
    const fetchedAt = new Date(existing.fetched_at as string).getTime();
    const ttl = existing.status === "error" ? ERROR_TTL_MS : TTL_MS;
    if (Date.now() - fetchedAt < ttl) return rowToResult(existing);
  }

  let result: UnfurlResult;
  try {
    result = await fetchUnfurl(url);
  } catch {
    result = {
      url,
      status: "error",
      title: null,
      description: null,
      imageUrl: null,
      faviconDataUri: null,
    };
  }

  await pool.query(
    `INSERT INTO link_unfurl
       (url, url_hash, status, title, description, image_url, favicon_data_uri, fetched_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now())
     ON CONFLICT (url_hash) DO UPDATE SET
       status = EXCLUDED.status,
       title = EXCLUDED.title,
       description = EXCLUDED.description,
       image_url = EXCLUDED.image_url,
       favicon_data_uri = EXCLUDED.favicon_data_uri,
       fetched_at = now(),
       updated_at = now()`,
    [
      url,
      urlHash,
      result.status,
      result.title,
      result.description,
      result.imageUrl,
      result.faviconDataUri,
    ],
  );

  return result;
};
