import type { KnipConfig } from "knip";

/**
 * Knip configuration.
 * @see https://knip.dev/overview/configuration
 */
const knipConfig: KnipConfig = {
  ignore: [
    // ODK config (consumed by external tooling)
    "odk.config.ts",
    "**/generated/**",
    "src/lib/config/drizzle.config.ts",
    "src/scripts/**",
    "src/jobs/**",
    "src/lib/db/db.ts",
    "src/lib/config/env.config.ts",
    // Instrumentation loaded via --import flag at runtime
    "src/instrumentation.ts",
    // Drizzle schema exports (relations, Select/Insert types) for ORM use
    "src/lib/db/schema/**",
    // preloaded by path into the server under test
    "src/__tests__/util/**",
  ],
  ignoreDependencies: [
    // OpenTelemetry deps used by instrumentation.ts (loaded via --import)
    "@opentelemetry/auto-instrumentations-node",
    "@opentelemetry/exporter-logs-otlp-http",
    "@opentelemetry/exporter-trace-otlp-http",
    "@opentelemetry/resources",
    "@opentelemetry/sdk-logs",
    "@opentelemetry/sdk-node",
    "@opentelemetry/semantic-conventions",
    "@dataplan/pg",
    // CLI used in dev-only package.json scripts (db:generate, db:migrate, etc.)
    "drizzle-kit",
  ],
  tags: ["-knipignore"],
};

export default knipConfig;
