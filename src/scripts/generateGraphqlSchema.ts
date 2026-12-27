import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { upsertActiveUser } from "@omnidotdev/providers/deleted-identity";
import { generateNKeysBetween } from "fractional-indexing";
import { EXPORTABLE, exportSchema } from "graphile-export";
import { printSchema } from "graphql";
import { makeSchema } from "postgraphile";
import { context, lambda, sideEffect } from "postgraphile/grafast";
import { replaceInFile } from "replace-in-file";

import { getDefaultOrganization } from "lib/auth/organizations";
import {
  checkPermission,
  deleteTuples,
  isAuthzEnabled,
  isTransactionalSyncMode,
  writeTuples,
} from "lib/authz";
import { calendarFeedUrl, projectOrganizationId } from "lib/calendar/feed";
import { fetchTaskActivity } from "lib/chronicle/taskActivity";
import graphilePreset from "lib/config/graphile.config";
import { pgPool } from "lib/db/db";
import { columns, userPreferences, users } from "lib/db/schema";
import { checkOrganizationLimit, isWithinLimit } from "lib/entitlements";
import {
  FEATURE_KEYS,
  billingBypassOrgIds,
} from "lib/graphql/plugins/authorization/constants";
import { validateOrgExists } from "lib/idp/validateOrg";
import { getOrCreateUnfurl } from "lib/links/unfurl";
import {
  cleanupAllProjectMedia,
  cleanupDereferencedMedia,
} from "lib/media/cleanupProjectMedia";
import { moderateText } from "lib/moderation";
import {
  resolveAssignmentDigestItem,
  resolveAssignmentEmail,
} from "lib/notifications/assignmentEmail";
import { enqueueAssignmentDigest } from "lib/notifications/digestQueue";
import {
  notifyCommentCreated,
  notifyNewMentions,
  notifyTaskMoved,
} from "lib/notifications/taskActivity";
import {
  listProjectProductGrants,
  productGrantProjectId,
  revokeProjectProductGrant,
} from "lib/products/projectGrants";
import { events, notifications } from "lib/providers";
import {
  deleteCommentFromIndex,
  deleteProjectFromIndex,
  deleteTaskFromIndex,
  indexComment,
  indexProject,
  indexTask,
  isSearchEnabled,
} from "lib/search";
import { moveTask } from "lib/tasks/moveTask";
import {
  apiTokenOrganizationId,
  createApiToken,
  listApiTokens,
  revokeApiToken,
} from "lib/tokens/apiTokens";
import {
  createCalendarFeedToken,
  createUserCalendarFeedToken,
  getCalendarFeedToken,
  getUserCalendarFeedToken,
  revokeCalendarFeedToken,
  revokeUserCalendarFeedToken,
} from "lib/tokens/calendarFeedTokens";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookEndpoints,
  rotateWebhookEndpointSecret,
  setWebhookEndpointEnabled,
  webhookEndpointOrganizationId,
} from "lib/webhooks/endpoints";

const SRC_DIR = `${__dirname}/..`;
const CACHE_DIR = `${__dirname}/../../.cache`;
const HASH_FILE = `${CACHE_DIR}/schema-hash`;

/**
 * Directories and files that affect the generated GraphQL schema.
 * Changes to any of these should trigger schema regeneration.
 *
 * Note: We don't track lib/authz, lib/entitlements, etc. because those
 * are just function references imported by the generated schema. Their
 * internal implementation doesn't affect the generated output - only
 * the plugin code that calls them matters.
 */
const SCHEMA_DEPENDENCIES = {
  directories: [
    // Database schema definitions → GraphQL types
    "lib/db/schema",
    // GraphQL plugins (EXPORTABLE code gets serialized into output)
    "lib/graphql/plugins",
  ],
  files: [
    // Graphile configuration (plugins list, schema settings)
    "lib/config/graphile.config.ts",
  ],
};

/**
 * Get all TypeScript files from a directory recursively.
 */
const getFilesFromDirectory = (dir: string): string[] => {
  const fullPath = join(SRC_DIR, dir);
  if (!existsSync(fullPath)) return [];

  return readdirSync(fullPath, { recursive: true })
    .filter((f): f is string => typeof f === "string" && f.endsWith(".ts"))
    .map((f) => join(dir, f))
    .sort();
};

/**
 * Compute hash of all files that affect schema generation.
 */
const computeSchemaHash = (): string => {
  const hash = createHash("sha256");

  // Collect all files from tracked directories
  const allFiles: string[] = [];

  for (const dir of SCHEMA_DEPENDENCIES.directories) {
    allFiles.push(...getFilesFromDirectory(dir));
  }

  // Add individual tracked files
  for (const file of SCHEMA_DEPENDENCIES.files) {
    if (existsSync(join(SRC_DIR, file))) {
      allFiles.push(file);
    }
  }

  // Sort for deterministic ordering
  allFiles.sort();

  // Hash each file's path and content
  for (const file of allFiles) {
    const fullPath = join(SRC_DIR, file);
    const content = readFileSync(fullPath);
    hash.update(file);
    hash.update(content);
  }

  return hash.digest("hex");
};

/**
 * Check if schema dependencies have changed since last generation.
 */
const hasSchemaChanged = (): boolean => {
  if (!existsSync(HASH_FILE)) return true;

  const currentHash = computeSchemaHash();
  const storedHash = readFileSync(HASH_FILE, "utf-8").trim();

  return currentHash !== storedHash;
};

/**
 * Generate a GraphQL schema from a Postgres database.
 * @see https://postgraphile.org/postgraphile/next/exporting-schema
 */
const generateGraphqlSchema = async () => {
  // skip if schema unchanged
  if (!hasSchemaChanged()) {
    console.info("[graphql:generate] Schema unchanged, skipping generation");
    return;
  }

  const { schema } = await makeSchema(graphilePreset);

  const generatedDirectory = `${__dirname}/../generated/graphql`;
  const schemaFilePath = `${generatedDirectory}/schema.executable.ts`;

  // create artifacts directory if it doesn't exist
  if (!existsSync(generatedDirectory))
    mkdirSync(generatedDirectory, { recursive: true });

  await exportSchema(schema, schemaFilePath, {
    mode: "typeDefs",
    modules: {
      "@omnidotdev/providers/deleted-identity": { upsertActiveUser },
      "graphile-export": { EXPORTABLE },
      "postgraphile/grafast": { context, lambda, sideEffect },
      "fractional-indexing": { generateNKeysBetween },
      "lib/db/db": { pgPool },
      "lib/tasks/moveTask": { moveTask },
      "lib/tokens/apiTokens": {
        createApiToken,
        revokeApiToken,
        apiTokenOrganizationId,
        listApiTokens,
      },
      "lib/tokens/calendarFeedTokens": {
        createCalendarFeedToken,
        revokeCalendarFeedToken,
        getCalendarFeedToken,
        createUserCalendarFeedToken,
        revokeUserCalendarFeedToken,
        getUserCalendarFeedToken,
      },
      "lib/calendar/feed": {
        calendarFeedUrl,
        projectOrganizationId,
      },
      "lib/webhooks/endpoints": {
        createWebhookEndpoint,
        rotateWebhookEndpointSecret,
        setWebhookEndpointEnabled,
        deleteWebhookEndpoint,
        webhookEndpointOrganizationId,
        listWebhookEndpoints,
      },
      "lib/chronicle/taskActivity": { fetchTaskActivity },
      "lib/links/unfurl": { getOrCreateUnfurl },
      "lib/authz": {
        checkPermission,
        deleteTuples,
        isAuthzEnabled,
        writeTuples,
        isTransactionalSyncMode,
      },
      "lib/entitlements": { isWithinLimit, checkOrganizationLimit },
      "lib/graphql/plugins/authorization/constants": {
        FEATURE_KEYS,
        billingBypassOrgIds,
      },
      "lib/auth/organizations": { getDefaultOrganization },
      "lib/idp/validateOrg": { validateOrgExists },
      "lib/media/cleanupProjectMedia": {
        cleanupAllProjectMedia,
        cleanupDereferencedMedia,
      },
      "lib/moderation": { moderateText },
      "lib/notifications/assignmentEmail": {
        resolveAssignmentEmail,
        resolveAssignmentDigestItem,
      },
      "lib/notifications/digestQueue": { enqueueAssignmentDigest },
      "lib/notifications/taskActivity": {
        notifyCommentCreated,
        notifyNewMentions,
        notifyTaskMoved,
      },
      "lib/products/projectGrants": {
        listProjectProductGrants,
        productGrantProjectId,
        revokeProjectProductGrant,
      },
      "lib/providers": { events, notifications },
      "lib/search": {
        deleteCommentFromIndex,
        deleteProjectFromIndex,
        deleteTaskFromIndex,
        indexComment,
        indexProject,
        indexTask,
        isSearchEnabled,
      },
      "lib/db/schema": { columns, userPreferences, users },
    },
  });

  await replaceInFile({
    files: schemaFilePath,
    from: /\/\* eslint-disable graphile-export\/export-instances, graphile-export\/export-methods, graphile-export\/export-plans, graphile-export\/exhaustive-deps \*\//g,
    to: "// @ts-nocheck",
  });

  // emit SDL
  writeFileSync(`${generatedDirectory}/schema.graphql`, printSchema(schema));

  // save hash
  if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(HASH_FILE, computeSchemaHash());

  console.info("[graphql:generate] Schema generated successfully");
};

await generateGraphqlSchema()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
