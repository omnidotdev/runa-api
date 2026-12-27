import { readFileSync } from "node:fs";

import { cors } from "@elysiajs/cors";
import { yoga } from "@elysiajs/graphql-yoga";
import { useOpenTelemetry } from "@envelop/opentelemetry";
import { useParserCache } from "@envelop/parser-cache";
import { useValidationCache } from "@envelop/validation-cache";
import { useDisableIntrospection } from "@graphql-yoga/plugin-disable-introspection";
import { trace } from "@opentelemetry/api";
import { Elysia } from "elysia";
import { schema } from "generated/graphql/schema.executable";
import { useGrafast } from "grafast/envelop";

import accountExportRoutes from "lib/accountExport/accountExportRoutes";
import { startWardenSyncPoller } from "lib/authz";
import { startStructuralReconciler } from "lib/authz/reconcile";
import authzRoutes from "lib/authz/routes";
import calendarFeedRoutes from "lib/calendar/feed.route";
import appConfig from "lib/config/app.config";
import {
  AUTHZ_API_URL,
  AUTH_SECRET,
  BUILD_VERSION,
  CORS_ALLOWED_ORIGINS,
  DATABASE_URL,
  PORT,
  isDevEnv,
  isProdEnv,
} from "lib/config/env.config";
import { dbPool, pgPool } from "lib/db/db";
import entitlementsWebhook from "lib/entitlements/webhooks";
import errorHandler from "lib/errors/errorHandler";
import createGraphqlContext from "lib/graphql/createGraphqlContext";
import {
  armorPlugin,
  authenticationPlugin,
  organizationsPlugin,
  useSafeQueryErrors,
} from "lib/graphql/plugins";
import tokenScopeGatePlugin from "lib/graphql/plugins/tokenScopeGate.plugin";
import {
  reportStalledWorkspacePurges,
  startWorkspacePurgeSweep,
  sweepPendingWorkspacePurges,
} from "lib/idp/deleteWorkspace";
import idpWebhook from "lib/idp/webhooks";
import safeYogaLogger from "lib/logging/safeYogaLogger";
import {
  attachmentDeleteRoutes,
  attachmentServeRoutes,
  attachmentUploadRoutes,
  projectAvatarRoutes,
  projectBackgroundRoutes,
} from "lib/media";
import { MAX_UPLOAD_BYTES } from "lib/media/mediaConfig";
import { createRateLimit } from "lib/middleware/rateLimit";
import { startDigestPoller } from "lib/notifications/digestQueue";
import productRoutes from "lib/products";
import {
  SEARCH_RECONCILE_INTERVAL_MS,
  initializeSearchIndexes,
  reconcileSearchIndex,
  search,
} from "lib/search";
import { startWebhookDeliveryPoller } from "lib/webhooks/delivery";

const commit = (() => {
  try {
    return readFileSync("/app/.git-sha", "utf-8").trim();
  } catch {
    return "unknown";
  }
})();

/** Health check timeout in milliseconds */
const HEALTH_CHECK_TIMEOUT_MS = 5000;

/**
 * Verify required environment variables are set.
 * Fails startup if critical configuration is missing.
 */
function verifyEnvConfig(): void {
  if (!DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  // Validate AUTH_SECRET strength (minimum 32 bytes for HKDF-SHA256 security)
  if (AUTH_SECRET && AUTH_SECRET.length < 32) {
    throw new Error(
      "AUTH_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 48",
    );
  }

  // biome-ignore lint/suspicious/noConsole: startup logging
  console.log("[Config] Environment variables verified");
}

/**
 * Verify database connectivity before starting.
 * Fails startup if the database is unreachable.
 */
async function verifyDatabaseHealth(): Promise<void> {
  try {
    const client = await pgPool.connect();

    try {
      await client.query("SELECT 1");
    } finally {
      client.release();
    }

    // biome-ignore lint/suspicious/noConsole: startup logging
    console.log("[Database] Connection verified");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown database error";
    throw new Error(`Database unavailable: ${message}`);
  }
}

/**
 * Check database health for readiness probe.
 */
async function checkDatabaseHealth(): Promise<boolean> {
  try {
    const client = await pgPool.connect();

    try {
      await client.query("SELECT 1");
      return true;
    } finally {
      client.release();
    }
  } catch {
    return false;
  }
}

/**
 * Verify PDP (authorization service) is healthy before starting.
 * Fails startup if authz is enabled but PDP is unavailable.
 */
async function verifyPdpHealth(): Promise<void> {
  if (!AUTHZ_API_URL) {
    if (isProdEnv) {
      console.error(
        "[AuthZ] AUTHZ_API_URL not set in production: failing closed, every permission check is denied",
      );
      return;
    }

    // biome-ignore lint/suspicious/noConsole: startup logging
    console.log("[AuthZ] Disabled or not configured, skipping health check");
    return;
  }

  try {
    const response = await fetch(`${AUTHZ_API_URL}/health`, {
      signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`PDP health check failed: ${response.status}`);
    }

    // biome-ignore lint/suspicious/noConsole: startup logging
    console.log("[AuthZ] PDP health check passed");
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown error during health check";
    console.error(`[AuthZ] PDP health check failed: ${message}`);
    throw new Error(`PDP unavailable: ${message}`);
  }
}

/**
 * Start the Elysia server with preflight checks.
 */
async function startServer(): Promise<void> {
  // Preflight: verify configuration and dependencies
  verifyEnvConfig();
  await verifyDatabaseHealth();
  await verifyPdpHealth();

  /**
   * Elysia server.
   */
  const app = new Elysia({
    serve: {
      // Bun rejects request bodies over 128MB by default, below the largest
      // per-file plan cap; leave headroom for multipart framing
      maxRequestBodySize: MAX_UPLOAD_BYTES + 1024 * 1024,
      ...(isDevEnv && {
        // https://elysiajs.com/patterns/configuration#serve-tls
        // https://bun.sh/guides/http/tls
        // NB: Elysia (and Bun) trust the well-known CA list curated by Mozilla (https://wiki.mozilla.org/CA/Included_Certificates), but they can be customized here if needed (`tls.ca` option)
        tls: {
          certFile: "cert.pem",
          keyFile: "key.pem",
        },
      }),
    },
  })
    // Generic answer to unexpected errors, ahead of the rate limiter and routes
    .use(errorHandler)
    .onAfterHandle(({ set }) => {
      set.headers["X-Content-Type-Options"] = "nosniff";
      set.headers["X-Frame-Options"] = "DENY";
      set.headers["X-XSS-Protection"] = "1; mode=block";
      set.headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    })
    .use(createRateLimit())
    .use(
      cors({
        origin: CORS_ALLOWED_ORIGINS!.split(","),
        methods: ["GET", "POST", "DELETE", "OPTIONS"],
      }),
    )
    .use(authzRoutes)
    .use(entitlementsWebhook)
    .use(idpWebhook)
    // "Download your data": Gatekeeper's service-key call, no user auth
    .use(accountExportRoutes)
    // First-party products (Halcyon) filing tasks in a granted project:
    // product service-key calls, never a user session
    .use(productRoutes)
    .use(calendarFeedRoutes)
    .use(attachmentUploadRoutes)
    .use(attachmentDeleteRoutes)
    .use(attachmentServeRoutes)
    .use(projectAvatarRoutes)
    .use(projectBackgroundRoutes)
    .use(
      yoga({
        schema,
        context: createGraphqlContext,
        graphiql: isDevEnv,
        // without the messages of the errors it masks
        logging: safeYogaLogger,
        plugins: [
          ...armorPlugin,
          authenticationPlugin,
          organizationsPlugin,
          // per-operation scope enforcement for API-token requests (no-op for
          // session requests; inert unless ACCEPT_API_TOKENS enables the token path)
          tokenScopeGatePlugin,
          // disable GraphQL schema introspection in production to mitigate reverse engineering
          isProdEnv && useDisableIntrospection(),
          // before the trace records errors
          isProdEnv && useSafeQueryErrors(),
          isProdEnv &&
            // Record operation names and timing only: variables, results, the
            // document, and resolver args carry secrets and personal data. The global
            // provider is passed so spans never fall back to the plugin's console
            // exporter, which prints them into the logs
            useOpenTelemetry(
              {
                variables: false,
                result: false,
                document: false,
                resolvers: false,
              },
              trace.getTracerProvider(),
            ),
          // parser and validation caches recommended for Grafast (https://grafast.org/grafast/servers#envelop)
          useParserCache(),
          useValidationCache(),
          useGrafast(),
        ],
      }),
    )
    // Health check endpoints for container orchestration
    .get("/health", () => ({ status: "ok", commit }))
    .get("/ready", async ({ set }) => {
      const dbHealthy = await checkDatabaseHealth();

      if (!dbHealthy) {
        set.status = 503;
        return { status: "unavailable", database: false };
      }

      return { status: "ok", database: true };
    })
    .get("/version", () => ({
      name: "@omnidotdev/runa-api",
      version: BUILD_VERSION || "0.1.0",
    }))
    .listen(PORT);

  // Initialize search indexes if search is enabled, then reconcile (self-heal)
  // the index from the database on boot and periodically thereafter so any
  // documents dropped by best-effort indexing are restored
  if (search) {
    initializeSearchIndexes()
      .then(() => reconcileSearchIndex())
      .catch((err) => {
        console.error("[Search] Failed to initialize/reconcile indexes:", err);
      });
    setInterval(() => {
      reconcileSearchIndex().catch((err) => {
        console.error("[Search] Periodic reconcile failed:", err);
      });
    }, SEARCH_RECONCILE_INTERVAL_MS).unref();
  }

  // Reconcile structural authorization tuples from the database on boot and
  // periodically, so any project/workspace tuple dropped by best-effort sync
  // is restored (a missing tuple silently locks members out of a board)
  startStructuralReconciler();

  // Start the durable Warden sync-queue poller so failed authz tuple
  // writes/deletes are retried with backoff (no-ops when authz is disabled)
  startWardenSyncPoller();

  // Start the assignment-email digest poller (sends grouped emails for users
  // whose cadence is "digest"; no-ops when there is nothing due)
  startDigestPoller();

  // Finish workspace purges whose stored objects or search documents could
  // not be removed when the workspace was deleted (no-ops when none pending),
  // and alert the operators about any still pending after a day
  startWorkspacePurgeSweep(async () => {
    const finished = await sweepPendingWorkspacePurges(dbPool);
    await reportStalledWorkspacePurges(dbPool);
    return finished;
  });

  // Start the outbound webhook delivery poller (fans domain events out to
  // workspace-registered endpoints; no-ops when there is nothing due)
  startWebhookDeliveryPoller();

  // biome-ignore lint/suspicious/noConsole: root logging
  console.log(
    `🦊 ${appConfig.name} Elysia server running at ${app.server?.url.toString().slice(0, -1)}`,
  );

  // biome-ignore lint/suspicious/noConsole: root logging
  console.log(
    `🧘 ${appConfig.name} GraphQL Yoga API running at ${app.server?.url}graphql`,
  );
}

// Start the server
startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
