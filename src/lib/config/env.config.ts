/**
 * Environment variables.
 */
export const {
  NODE_ENV,
  PORT = 4000,
  // https://stackoverflow.com/a/68578294
  HOST = "0.0.0.0",
  DATABASE_URL,
  AUTH_SECRET,
  AUTH_BASE_URL,
  // Accepted `aud` values for Gatekeeper JWT access tokens (comma-separated)
  GATEKEEPER_AUDIENCE,
  // `enforce` (default) rejects a JWT minted for another audience; `warn` logs
  GATEKEEPER_AUDIENCE_MODE,
  GRAPHQL_MAX_COMPLEXITY_COST,
  CORS_ALLOWED_ORIGINS,
  PROTECT_ROUTES,
  ACCEPT_API_TOKENS,
  AUTH_DEBUG,
  BILLING_BYPASS_ORG_IDS,
  BILLING_BASE_URL,
  BILLING_WEBHOOK_SECRET,
  BILLING_SERVICE_API_KEY,
  // AuthZ - feature flag and PDP URL for permission checks

  AUTHZ_API_URL,
  AUTHZ_SYNC_MODE,
  // IDP webhook
  IDP_WEBHOOK_SECRET,
  // Vortex workflow engine (for durable authz tuple sync)
  VORTEX_API_URL,
  VORTEX_AUTHZ_WEBHOOK_SECRET,
  /** Vortex event streaming API key */
  VORTEX_API_KEY,
  // Service key for AuthZ API (service-to-service auth)
  AUTHZ_SERVICE_KEY,
  // Build metadata
  BUILD_VERSION,
  // Meilisearch (unified search)
  MEILISEARCH_URL,
  MEILISEARCH_MASTER_KEY,
  // Content moderation (Say Less). When unset, moderation is a noop (content
  // always allowed).
  SAY_LESS_URL,
  // Key Say Less identifies this service by, sent as `x-api-key`
  SAY_LESS_API_KEY,
  // Image moderation (See Less). When unset, image moderation is a noop. URL of
  // the See Less service plus the API key it authenticates callers with.
  SEE_LESS_API_URL,
  SEE_LESS_API_KEY,
  // Object storage for task attachments (S3-compatible: Garage in prod, MinIO self-host)
  S3_BUCKET,
  S3_REGION,
  S3_ENDPOINT,
  S3_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY,
  // Optional CDN/public base URL override for stored objects
  S3_PUBLIC_BASE_URL,
  // Public base URL of this API, used to build proxied attachment URLs
  PUBLIC_API_URL,
  // Public origin of the web app, used to build task deep-links in emails
  APP_BASE_URL,
  // Transactional email (Herald). When unset, notification emails are a noop
  HERALD_API_URL,
  HERALD_API_KEY,
  HERALD_FROM_EMAIL,
  // Audit/activity feed (Chronicle). When unset, the task activity feed is empty.
  CHRONICLE_API_URL,
  // Chronicle service read key (limited to runa's events). Required with the URL
  CHRONICLE_SERVICE_KEY,
} = process.env;

/**
 * Shared key Gatekeeper presents to `GET /account-export/:userId` when it
 * builds a person's "Download your data" archive. Read on every request;
 * unset or blank refuses every export call
 */
export const accountExportServiceKey = (): string | undefined =>
  process.env.ACCOUNT_EXPORT_SERVICE_KEY;

/**
 * Service keys first-party products (Halcyon) authenticate to the product
 * routes with, as JSON `{ "<product>": "<sha256 hex of the key>" }`. Only the
 * hashes live here; the plaintext stays with the product. Read on every
 * request; unset, blank, or malformed refuses every product call
 */
export const productServiceKeysConfig = (): string | undefined =>
  process.env.PRODUCT_SERVICE_KEYS;

export const isDevEnv = NODE_ENV === "development";
export const isProdEnv = NODE_ENV === "production";
export const protectRoutes = isProdEnv || PROTECT_ROUTES === "true";

/**
 * Whether the GraphQL API accepts scoped workspace API tokens (`runa_...`) as a
 * bearer credential, in addition to Gatekeeper user sessions. Default OFF: the
 * token-acceptance path is dark-launched and inert until this is set, so it can
 * be enabled only after an end-to-end smoke test against the live authed stack.
 */
export const acceptApiTokens = ACCEPT_API_TOKENS === "true";

/**
 * Audiences a Gatekeeper JWT access token may carry to be accepted. Runa's own
 * web sessions use opaque tokens and are unaffected; JWTs reach this API from
 * the Runa MCP server after a browser sign-in (aud https://mcp.runa.omni.dev),
 * and a JWT minted for another Omni service is refused
 */
export const gatekeeperAudiences = (
  GATEKEEPER_AUDIENCE ?? "https://mcp.runa.omni.dev"
)
  .split(",")
  .map((audience) => audience.trim().replace(/\/+$/, ""))
  .filter(Boolean);

/** Whether an audience mismatch rejects the token (`enforce`) or only logs */
export const enforceGatekeeperAudience = GATEKEEPER_AUDIENCE_MODE !== "warn";

/** Whether search indexing is enabled */
export const isSearchEnabled = !!MEILISEARCH_URL && !!MEILISEARCH_MASTER_KEY;

/** Whether object storage (attachments) is configured */
export const isStorageEnabled = !!S3_BUCKET;

/** Whether content moderation (Say Less) is configured */
export const isModerationEnabled = !!SAY_LESS_URL;

/** Whether image moderation (See Less) is configured */
export const isImageModerationEnabled = !!SEE_LESS_API_URL;

/** Whether transactional email (Herald) is configured */
export const isNotificationsEnabled = !!(
  HERALD_API_URL &&
  HERALD_API_KEY &&
  HERALD_FROM_EMAIL
);

/** Whether the audit/activity feed (Chronicle) is configured */
export const isAuditEnabled = !!CHRONICLE_API_URL && !!CHRONICLE_SERVICE_KEY;

// Startup warnings for optional integrations
if (!BILLING_BASE_URL)
  console.warn("BILLING_BASE_URL not set, billing disabled");
// Authorization fails closed in production: with no service to ask, every
// permission check is denied (see lib/authz), so say so loudly
if (!AUTHZ_API_URL && isProdEnv)
  console.error(
    "AUTHZ_API_URL not set in production, every permission check is denied until it is configured",
  );
else if (!AUTHZ_API_URL)
  console.warn(
    "AUTHZ_API_URL not set, authorization disabled (every permission check is allowed outside production)",
  );
if (!VORTEX_API_URL)
  console.warn("VORTEX_API_URL not set, event streaming disabled");
if (!VORTEX_API_KEY)
  console.warn("VORTEX_API_KEY not set, event streaming auth disabled");
if (!AUTHZ_SERVICE_KEY)
  console.warn("AUTHZ_SERVICE_KEY not set, AuthZ service auth disabled");
if (!MEILISEARCH_URL) console.warn("MEILISEARCH_URL not set, search disabled");
if (!S3_BUCKET)
  console.warn("S3_BUCKET not set, task attachments disabled (uploads no-op)");
if (!SAY_LESS_URL)
  console.warn("SAY_LESS_URL not set, content moderation disabled");
else if (!SAY_LESS_API_KEY)
  console.warn(
    "SAY_LESS_API_KEY not set, moderation checks are sent to Say Less without a key",
  );
if (!SEE_LESS_API_URL)
  console.warn("SEE_LESS_API_URL not set, image moderation disabled");
if (!isNotificationsEnabled)
  console.warn(
    "HERALD_API_URL/HERALD_API_KEY/HERALD_FROM_EMAIL not set, notification emails disabled (noop)",
  );
if (!APP_BASE_URL)
  console.warn("APP_BASE_URL not set, task links in emails will be omitted");
if (!CHRONICLE_API_URL)
  console.warn("CHRONICLE_API_URL not set, task activity feed disabled");
else if (!CHRONICLE_SERVICE_KEY)
  console.warn("CHRONICLE_SERVICE_KEY not set, task activity feed disabled");
if (!accountExportServiceKey()?.trim())
  console.warn(
    "ACCOUNT_EXPORT_SERVICE_KEY not set, Download your data exports disabled",
  );
if (!productServiceKeysConfig()?.trim())
  console.warn(
    "PRODUCT_SERVICE_KEYS not set, first-party product project grants (Halcyon tasks) disabled",
  );
