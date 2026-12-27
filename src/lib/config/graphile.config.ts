import { PgAggregatesPreset } from "@graphile/pg-aggregates";
import { PgSimplifyInflectionPreset } from "@graphile/simplify-inflection";
import { makePgService } from "postgraphile/adaptors/pg";
import { PostGraphileAmberPreset } from "postgraphile/presets/amber";
import { PostGraphileConnectionFilterPreset } from "postgraphile-plugin-connection-filter";

import {
  AssigneePlugin,
  ColumnPlugin,
  EmojiPlugin,
  ImmutableKeysPlugin,
  LabelPlugin,
  NoRelationFiltersPlugin,
  NotificationPreferencePlugin,
  PostPlugin,
  PrimaryKeyMutationsOnlyPlugin,
  ProjectColumnPlugin,
  ProjectLinkPlugin,
  ProjectPlugin,
  ReadScopePlugin,
  SettingsPlugin,
  SmartTagPlugin,
  TaskLabelPlugin,
  TaskPlugin,
  UserByEmailLookupPlugin,
  UserPlugin,
  UserPreferencePlugin,
} from "lib/graphql/plugins/authorization";
import { AuthzSyncPlugin } from "lib/graphql/plugins/authz";
import CalendarFeedPlugin from "lib/graphql/plugins/calendar/CalendarFeed.plugin";
import {
  DefaultColumnsPlugin,
  DefaultUserPreferencePlugin,
} from "lib/graphql/plugins/defaults";
import { EventEmissionPlugin } from "lib/graphql/plugins/events";
import { UserIdResolverPlugin } from "lib/graphql/plugins/idp";
import LinkPreviewPlugin from "lib/graphql/plugins/links/LinkPreview.plugin";
import { MediaCleanupPlugin } from "lib/graphql/plugins/media";
import { ContentModerationPlugin } from "lib/graphql/plugins/moderation";
import {
  AssignmentNotificationPlugin,
  TaskNotificationPlugin,
} from "lib/graphql/plugins/notifications";
import ObserverPlugin from "lib/graphql/plugins/observer.plugin";
import ProductGrantPlugin from "lib/graphql/plugins/products/ProductGrant.plugin";
import {
  PostSearchPlugin,
  ProjectSearchPlugin,
  TaskSearchPlugin,
} from "lib/graphql/plugins/search";
import MoveTaskPlugin from "lib/graphql/plugins/tasks/MoveTask.plugin";
import TaskActivityPlugin from "lib/graphql/plugins/tasks/TaskActivity.plugin";
import ApiTokenPlugin from "lib/graphql/plugins/tokens/ApiToken.plugin";
import ViewerPlugin from "lib/graphql/plugins/viewer/Viewer.plugin";
import WebhookEndpointPlugin from "lib/graphql/plugins/webhooks/WebhookEndpoint.plugin";
import { DATABASE_URL, isDevEnv, isProdEnv } from "./env.config";

/**
 * Graphile preset.
 */
const graphilePreset: GraphileConfig.Preset = {
  extends: [
    PostGraphileAmberPreset,
    PgSimplifyInflectionPreset,
    PostGraphileConnectionFilterPreset,
    PgAggregatesPreset,
  ],
  plugins: [
    // Observer plugin (exposes current authenticated user)
    ObserverPlugin,
    // IDP user ID resolver (translates IDP user IDs to local user IDs)
    UserIdResolverPlugin,
    // Authorization plugins (pre-mutation validation)
    AssigneePlugin,
    ColumnPlugin,
    EmojiPlugin,
    LabelPlugin,
    PostPlugin,
    PrimaryKeyMutationsOnlyPlugin,
    ProjectPlugin,
    ProjectColumnPlugin,
    ProjectLinkPlugin,
    SettingsPlugin,
    SmartTagPlugin,
    // No update may rewrite a row's primary key, parent, or owner, so a row
    // keeps the author and tenant its create was checked against
    ImmutableKeysPlugin,
    // Read-side row scoping for every select of workspace data
    ReadScopePlugin,
    // Relation filters and aggregate ordering run subqueries the read scope
    // never sees; only explicitly whitelisted relations stay filterable
    NoRelationFiltersPlugin,
    UserByEmailLookupPlugin,
    TaskPlugin,
    TaskLabelPlugin,
    // Custom moveTask mutation (cross-project move with number reassignment)
    MoveTaskPlugin,
    // Caller identity + workspaces (viewer, viewerWorkspaces) for integrations
    ViewerPlugin,
    // Custom webhook-endpoint management mutations (admin-gated; secret shown once)
    WebhookEndpointPlugin,
    // Custom API-token management mutations (admin-gated; plaintext shown once)
    ApiTokenPlugin,
    // Connected first-party products per project (list: member, revoke: admin)
    ProductGrantPlugin,
    // Custom calendar-feed management mutations (admin-gated; feed URL shown once)
    CalendarFeedPlugin,
    // Custom linkPreview query (server-side OpenGraph/favicon unfurl)
    LinkPreviewPlugin,
    // Custom taskActivity query (per-task audit feed from Chronicle)
    TaskActivityPlugin,
    UserPlugin,
    UserPreferencePlugin,
    NotificationPreferencePlugin,
    // Content moderation plugin (pre-mutation Say Less screening)
    ContentModerationPlugin,
    // AuthZ sync plugin (post-mutation sync to PDP)
    AuthzSyncPlugin,
    // Default resource seeding plugins
    DefaultColumnsPlugin,
    DefaultUserPreferencePlugin,
    // Event emission plugin
    EventEmissionPlugin,
    // Assignment notification plugin (post-mutation email + event)
    AssignmentNotificationPlugin,
    // Task-activity notification plugin (comment, mention, and move emails)
    TaskNotificationPlugin,
    // Media cleanup plugin (post-mutation orphaned-object deletion)
    MediaCleanupPlugin,
    // Search indexing plugins
    ProjectSearchPlugin,
    TaskSearchPlugin,
    PostSearchPlugin,
  ],
  disablePlugins: ["PgIndexBehaviorsPlugin"],
  schema: {
    // No mutation addresses a row by its global node id: those variants
    // (`updateProjectById`, `deleteTaskById`, ...) are separate fields that the
    // authorization wrappers, keyed by mutation name, never cover
    defaultBehavior: "-nodeId:resource:update -nodeId:resource:delete",
    retryOnInitFail: isProdEnv,
    sortExport: true,
    pgForbidSetofFunctionsToReturnNull: true,
    jsonScalarAsString: false,
    // See https://github.com/graphile-contrib/postgraphile-plugin-connection-filter?tab=readme-ov-file#handling-null-and-empty-objects
    connectionFilterAllowNullInput: true,
    connectionFilterAllowEmptyObjectInput: true,
  },
  pgServices: [
    makePgService({ connectionString: DATABASE_URL, schemas: ["public"] }),
  ],
  grafast: { explain: isDevEnv },
};

export default graphilePreset;
