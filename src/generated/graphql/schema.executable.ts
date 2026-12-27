// @ts-nocheck
import { LIST_TYPES, PgBooleanFilter, PgCondition, PgDeleteSingleStep, PgExecutor, PgOrFilter, TYPES, assertPgClassSingleStep, listOfCodec, makeRegistry, pgDeleteSingle, pgInsertSingle, pgSelectFromRecord, pgUpdateSingle, pgWhereConditionSpecListToSQL, recordCodec, sqlValueWithCodec } from "@dataplan/pg";
import { upsertActiveUser } from "@omnidotdev/providers/deleted-identity";
import { generateNKeysBetween } from "fractional-indexing";
import { ConnectionStep, EdgeStep, ExecutableStep, Modifier, ObjectStep, __ValueStep, access, assertStep, bakedInputRuntime, connection, constant, context, createObjectAndApplyChildren, first, get as get2, inhibitOnNull, inspect, isStep, lambda, list, makeDecodeNodeId, makeDecodeNodeIdRuntime, makeGrafastSchema, markSyncAndSafe, object, sideEffect } from "grafast";
import { GraphQLError, Kind } from "graphql";
import { checkPermission, deleteTuples, isAuthzEnabled, isTransactionalSyncMode, writeTuples } from "lib/authz";
import { calendarFeedUrl, projectOrganizationId } from "lib/calendar/feed";
import { fetchTaskActivity } from "lib/chronicle/taskActivity";
import { pgPool } from "lib/db/db";
import { columns, userPreferences, users } from "lib/db/schema";
import { isWithinLimit } from "lib/entitlements";
import { FEATURE_KEYS, billingBypassOrgIds } from "lib/graphql/plugins/authorization/constants";
import { getOrCreateUnfurl } from "lib/links/unfurl";
import { cleanupAllProjectMedia, cleanupDereferencedMedia } from "lib/media/cleanupProjectMedia";
import { moderateText } from "lib/moderation";
import { resolveAssignmentDigestItem, resolveAssignmentEmail } from "lib/notifications/assignmentEmail";
import { enqueueAssignmentDigest } from "lib/notifications/digestQueue";
import { notifyCommentCreated, notifyNewMentions, notifyTaskMoved } from "lib/notifications/taskActivity";
import { listProjectProductGrants, productGrantProjectId, revokeProjectProductGrant } from "lib/products/projectGrants";
import { events, notifications } from "lib/providers";
import { deleteCommentFromIndex, deleteProjectFromIndex, deleteTaskFromIndex, indexComment, indexProject, indexTask } from "lib/search";
import { moveTask } from "lib/tasks/moveTask";
import { apiTokenOrganizationId, createApiToken, listApiTokens, revokeApiToken } from "lib/tokens/apiTokens";
import { createCalendarFeedToken, createUserCalendarFeedToken, getCalendarFeedToken, getUserCalendarFeedToken, revokeCalendarFeedToken, revokeUserCalendarFeedToken } from "lib/tokens/calendarFeedTokens";
import { createWebhookEndpoint, deleteWebhookEndpoint, listWebhookEndpoints, rotateWebhookEndpointSecret, setWebhookEndpointEnabled, webhookEndpointOrganizationId } from "lib/webhooks/endpoints";
import { sql } from "pg-sql2";
const rawNodeIdCodec = {
  name: "raw",
  encode: markSyncAndSafe(function rawEncode(value) {
    return typeof value === "string" ? value : null;
  }),
  decode: markSyncAndSafe(function rawDecode(value) {
    return typeof value === "string" ? value : null;
  })
};
const EMPTY_OBJECT = Object.freeze({});
const makeTableNodeIdHandler = ({
  typeName,
  nodeIdCodec,
  resource,
  identifier,
  pk,
  deprecationReason
}) => {
  return {
    typeName,
    codec: nodeIdCodec,
    plan($record) {
      return list([constant(identifier, !1), ...pk.map(attribute => $record.get(attribute))]);
    },
    getSpec($list) {
      return Object.fromEntries(pk.map((attribute, index) => [attribute, inhibitOnNull(access($list, [index + 1]))]));
    },
    getIdentifiers(value) {
      return value.slice(1);
    },
    get(spec) {
      return resource.get(spec);
    },
    match(obj) {
      return obj[0] === identifier;
    },
    deprecationReason
  };
};
const base64JSONNodeIdCodec = {
  name: "base64JSON",
  encode: markSyncAndSafe(function base64JSONEncode(value) {
    return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
  }),
  decode: markSyncAndSafe(function base64JSONDecode(value) {
    return JSON.parse(Buffer.from(value, "base64").toString("utf8"));
  })
};
const executor = new PgExecutor({
  name: "main",
  context() {
    const ctx = context();
    return object({
      pgSettings: ctx.get("pgSettings"),
      withPgClient: ctx.get("withPgClient")
    });
  }
});
const apiTokenIdentifier = sql.identifier("public", "api_token");
const apiTokenCodec = recordCodec({
  name: "apiToken",
  identifier: apiTokenIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    name: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    token_hash: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    scopes: {
      codec: LIST_TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_by: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    last_used_at: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    revoked_at: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17393",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "api_token"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const assigneeIdentifier = sql.identifier("public", "assignee");
const spec_assignee = {
  name: "assignee",
  identifier: assigneeIdentifier,
  attributes: {
    __proto__: null,
    user_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    task_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    deleted_at: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16404",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "assignee"
    },
    tags: {
      __proto__: null,
      behavior: "-update"
    }
  },
  executor: executor
};
const assigneeCodec = recordCodec(spec_assignee);
const attachmentIdentifier = sql.identifier("public", "attachment");
const spec_attachment = {
  name: "attachment",
  identifier: attachmentIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    task_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    post_id: {
      codec: TYPES.uuid,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    author_id: {
      codec: TYPES.uuid,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    filename: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    mime_type: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    file_size: {
      codec: TYPES.int,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    kind: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    storage_key: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    url: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    width: {
      codec: TYPES.int,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    height: {
      codec: TYPES.int,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    metadata: {
      codec: TYPES.jsonb,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17159",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "attachment"
    },
    tags: {
      __proto__: null,
      behavior: "-insert -update -delete"
    }
  },
  executor: executor
};
const attachmentCodec = recordCodec(spec_attachment);
const calendarFeedTokenIdentifier = sql.identifier("public", "calendar_feed_token");
const calendarFeedTokenCodec = recordCodec({
  name: "calendarFeedToken",
  identifier: calendarFeedTokenIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    token_hash: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_by: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    last_used_at: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    revoked_at: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    user_id: {
      codec: TYPES.uuid,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17411",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "calendar_feed_token"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const columnIdentifier = sql.identifier("public", "column");
const spec_column = {
  name: "column",
  identifier: columnIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    title: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    index: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    icon: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    is_done: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16415",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "column"
    }
  },
  executor: executor
};
const columnCodec = recordCodec(spec_column);
const deletedIdentityIdentifier = sql.identifier("public", "deleted_identity");
const deletedIdentityCodec = recordCodec({
  name: "deletedIdentity",
  identifier: deletedIdentityIdentifier,
  attributes: {
    __proto__: null,
    identity_hash: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    deleted_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17534",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "deleted_identity"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const emojiIdentifier = sql.identifier("public", "emoji");
const spec_emoji = {
  name: "emoji",
  identifier: emojiIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    emoji: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    post_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    user_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16778",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "emoji"
    }
  },
  executor: executor
};
const emojiCodec = recordCodec(spec_emoji);
const labelIdentifier = sql.identifier("public", "label");
const spec_label = {
  name: "label",
  identifier: labelIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    name: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    color: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    icon: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16607",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "label"
    }
  },
  executor: executor
};
const labelCodec = recordCodec(spec_label);
const linkUnfurlIdentifier = sql.identifier("public", "link_unfurl");
const linkUnfurlCodec = recordCodec({
  name: "linkUnfurl",
  identifier: linkUnfurlIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    url: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    url_hash: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    status: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    title: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    description: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    image_url: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    favicon_data_uri: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    fetched_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17329",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "link_unfurl"
    },
    tags: {
      __proto__: null,
      behavior: "-insert -update -delete -connection -list -single"
    }
  },
  executor: executor
});
const notificationDigestQueueIdentifier = sql.identifier("public", "notification_digest_queue");
const notificationDigestQueueCodec = recordCodec({
  name: "notificationDigestQueue",
  identifier: notificationDigestQueueIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    user_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    payload: {
      codec: TYPES.jsonb,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    send_after: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17242",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "notification_digest_queue"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const notificationPreferenceIdentifier = sql.identifier("public", "notification_preference");
const spec_notificationPreference = {
  name: "notificationPreference",
  identifier: notificationPreferenceIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    user_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    email_task_assigned: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    task_assigned_cadence: {
      codec: TYPES.text,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    email_task_comment: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    email_task_mention: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    email_task_moved: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17220",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "notification_preference"
    }
  },
  executor: executor
};
const notificationPreferenceCodec = recordCodec(spec_notificationPreference);
const postIdentifier = sql.identifier("public", "post");
const spec_post = {
  name: "post",
  identifier: postIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    title: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    description: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    author_id: {
      codec: TYPES.uuid,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    task_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16428",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "post"
    }
  },
  executor: executor
};
const postCodec = recordCodec(spec_post);
const productProjectGrantIdentifier = sql.identifier("public", "product_project_grant");
const productProjectGrantCodec = recordCodec({
  name: "productProjectGrant",
  identifier: productProjectGrantIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    column_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    product: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    granted_by: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17476",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "product_project_grant"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const productTaskRequestIdentifier = sql.identifier("public", "product_task_request");
const productTaskRequestCodec = recordCodec({
  name: "productTaskRequest",
  identifier: productTaskRequestIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    grant_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    idempotency_key: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    task_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17506",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "product_task_request"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const projectIdentifier = sql.identifier("public", "project");
const spec_project = {
  name: "project",
  identifier: projectIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    name: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    description: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    prefix: {
      codec: TYPES.varchar,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_column_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    slug: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    column_index: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    is_public: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    next_task_number: {
      codec: TYPES.int,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    color: {
      codec: TYPES.varchar,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    image: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    background: {
      codec: TYPES.jsonb,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    image_lqip: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16441",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project"
    }
  },
  executor: executor
};
const projectCodec = recordCodec(spec_project);
const projectColumnIdentifier = sql.identifier("public", "project_column");
const spec_projectColumn = {
  name: "projectColumn",
  identifier: projectColumnIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    icon: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    title: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    index: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16672",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_column"
    }
  },
  executor: executor
};
const projectColumnCodec = recordCodec(spec_projectColumn);
const projectLabelIdentifier = sql.identifier("public", "project_label");
const spec_projectLabel = {
  name: "projectLabel",
  identifier: projectLabelIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    name: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    color: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    icon: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16990",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_label"
    },
    tags: {
      __proto__: null,
      behavior: "-insert -update -delete"
    }
  },
  executor: executor
};
const projectLabelCodec = recordCodec(spec_projectLabel);
const projectLinkIdentifier = sql.identifier("public", "project_link");
const spec_projectLink = {
  name: "projectLink",
  identifier: projectLinkIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    url: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    title: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    order: {
      codec: TYPES.int,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17072",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_link"
    }
  },
  executor: executor
};
const projectLinkCodec = recordCodec(spec_projectLink);
const projectMediaIdentifier = sql.identifier("public", "project_media");
const projectMediaCodec = recordCodec({
  name: "projectMedia",
  identifier: projectMediaIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    slot: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    storage_key: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    file_size: {
      codec: TYPES.int,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17451",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_media"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const projectProjectLabelIdentifier = sql.identifier("public", "project_project_label");
const spec_projectProjectLabel = {
  name: "projectProjectLabel",
  identifier: projectProjectLabelIdentifier,
  attributes: {
    __proto__: null,
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_label_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17006",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_project_label"
    },
    tags: {
      __proto__: null,
      behavior: "-insert -update -delete"
    }
  },
  executor: executor
};
const projectProjectLabelCodec = recordCodec(spec_projectProjectLabel);
const settingsIdentifier = sql.identifier("public", "settings");
const spec_settings = {
  name: "settings",
  identifier: settingsIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    view_mode: {
      codec: TYPES.varchar,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    billing_account_id: {
      codec: TYPES.text,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    subscription_id: {
      codec: TYPES.text,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    deleted_at: {
      codec: TYPES.timestamp,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    deletion_reason: {
      codec: TYPES.text,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16490",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "settings"
    },
    tags: {
      __proto__: null,
      behavior: "-insert -delete"
    }
  },
  executor: executor
};
const settingsCodec = recordCodec(spec_settings);
const taskIdentifier = sql.identifier("public", "task");
const spec_task = {
  name: "task",
  identifier: taskIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    content: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    description: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    priority: {
      codec: TYPES.varchar,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    author_id: {
      codec: TYPES.uuid,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    column_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    due_date: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    column_index: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    number: {
      codec: TYPES.int,
      extensions: {
        tags: {
          behavior: "-attribute:insert -attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    due_has_time: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16456",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "task"
    }
  },
  executor: executor
};
const taskCodec = recordCodec(spec_task);
const taskLabelIdentifier = sql.identifier("public", "task_label");
const spec_taskLabel = {
  name: "taskLabel",
  identifier: taskLabelIdentifier,
  attributes: {
    __proto__: null,
    task_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    label_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16621",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "task_label"
    },
    tags: {
      __proto__: null,
      behavior: "-update"
    }
  },
  executor: executor
};
const taskLabelCodec = recordCodec(spec_taskLabel);
const userIdentifier = sql.identifier("public", "user");
const spec_user = {
  name: "user",
  identifier: userIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    identity_provider_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-attribute:update"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    name: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    avatar_url: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    email: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        tags: {
          behavior: "-*"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16475",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "user"
    }
  },
  executor: executor
};
const userCodec = recordCodec(spec_user);
const userPreferenceIdentifier = sql.identifier("public", "user_preference");
const spec_userPreference = {
  name: "userPreference",
  identifier: userPreferenceIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    user_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    project_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    hidden_column_ids: {
      codec: LIST_TYPES.text,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    view_mode: {
      codec: TYPES.varchar,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    pin_order: {
      codec: TYPES.int,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "16689",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "user_preference"
    }
  },
  executor: executor
};
const userPreferenceCodec = recordCodec(spec_userPreference);
const wardenSyncQueueIdentifier = sql.identifier("public", "warden_sync_queue");
const wardenSyncQueueCodec = recordCodec({
  name: "wardenSyncQueue",
  identifier: wardenSyncQueueIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    operation: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    payload: {
      codec: TYPES.jsonb,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    attempts: {
      codec: TYPES.int,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    max_attempts: {
      codec: TYPES.int,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    last_error: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    next_retry_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17200",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "warden_sync_queue"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const webhookDeliveryIdentifier = sql.identifier("public", "webhook_delivery");
const webhookDeliveryCodec = recordCodec({
  name: "webhookDelivery",
  identifier: webhookDeliveryIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    endpoint_id: {
      codec: TYPES.uuid,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    event_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    event_type: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    payload: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    attempts: {
      codec: TYPES.int,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    max_attempts: {
      codec: TYPES.int,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    last_error: {
      codec: TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    next_retry_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    delivered_at: {
      codec: TYPES.timestamptz,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17350",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "webhook_delivery"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const webhookEndpointIdentifier = sql.identifier("public", "webhook_endpoint");
const webhookEndpointCodec = recordCodec({
  name: "webhookEndpoint",
  identifier: webhookEndpointIdentifier,
  attributes: {
    __proto__: null,
    id: {
      codec: TYPES.uuid,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    organization_id: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    url: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    secret: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    event_types: {
      codec: LIST_TYPES.text,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    enabled: {
      codec: TYPES.boolean,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_by: {
      codec: TYPES.text,
      notNull: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    created_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    },
    updated_at: {
      codec: TYPES.timestamptz,
      notNull: true,
      hasDefault: true,
      extensions: {
        __proto__: null,
        canSelect: true,
        canInsert: true,
        canUpdate: true
      }
    }
  },
  extensions: {
    oid: "17371",
    isTableLike: true,
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "webhook_endpoint"
    },
    tags: {
      __proto__: null,
      behavior: "-*"
    }
  },
  executor: executor
});
const assigneeUniques = [{
  attributes: ["task_id", "user_id"],
  isPrimary: true
}, {
  attributes: ["task_id", "user_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const readerOrgIds = () => lambda(context(), ctx => {
  const c = ctx;
  if (!c.observer) return [];
  if (c.apiTokenPrincipal) return [c.apiTokenPrincipal.organizationId];
  return (c.organizations ?? []).map(org => org.id);
});
const visibleProjectIds = $step => {
  const orgs = $step.placeholder(readerOrgIds(), listOfCodec(TYPES.text));
  return sql`(select p.id from public.project p where (p.organization_id = any(${orgs}) or p.is_public) and not exists (select 1 from public.settings s where s.organization_id = p.organization_id and s.deleted_at is not null))`;
};
const visibleTaskIds = $step => sql`(select t.id from public.task t where t.project_id in ${visibleProjectIds($step)})`;
const key7 = $step => {
  $step.where(sql`${$step.alias}.task_id in ${visibleTaskIds($step)}`);
};
const assignee_resourceOptionsConfig = {
  executor: executor,
  name: "assignee",
  identifier: "main.public.assignee",
  from: assigneeIdentifier,
  codec: assigneeCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "assignee"
    },
    tags: {
      behavior: "-update"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: assigneeUniques,
  selectAuth: key7
};
const attachmentUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const attachment_resourceOptionsConfig = {
  executor: executor,
  name: "attachment",
  identifier: "main.public.attachment",
  from: attachmentIdentifier,
  codec: attachmentCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "attachment"
    },
    tags: {
      behavior: "-insert -update -delete"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: attachmentUniques,
  selectAuth: key7
};
const calendar_feed_token_resourceOptionsConfig = {
  executor: executor,
  name: "calendar_feed_token",
  identifier: "main.public.calendar_feed_token",
  from: calendarFeedTokenIdentifier,
  codec: calendarFeedTokenCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "calendar_feed_token"
    },
    tags: {
      behavior: "-*"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: [{
    attributes: ["id"],
    isPrimary: true
  }]
};
const columnUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const key72 = $step => {
  $step.where(sql`${$step.alias}.project_id in ${visibleProjectIds($step)}`);
};
const column_resourceOptionsConfig = {
  executor: executor,
  name: "column",
  identifier: "main.public.column",
  from: columnIdentifier,
  codec: columnCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "column"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: columnUniques,
  selectAuth: key72
};
const emojiUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const emoji_resourceOptionsConfig = {
  executor: executor,
  name: "emoji",
  identifier: "main.public.emoji",
  from: emojiIdentifier,
  codec: emojiCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "emoji"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: emojiUniques,
  selectAuth($step) {
    $step.where(sql`${$step.alias}.post_id in (select po.id from public.post po where po.task_id in ${visibleTaskIds($step)})`);
  }
};
const labelUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const label_resourceOptionsConfig = {
  executor: executor,
  name: "label",
  identifier: "main.public.label",
  from: labelIdentifier,
  codec: labelCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "label"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: labelUniques,
  selectAuth($step) {
    const orgs = $step.placeholder(readerOrgIds(), listOfCodec(TYPES.text));
    $step.where(sql`(${$step.alias}.project_id in ${visibleProjectIds($step)} or (${$step.alias}.project_id is null and ${$step.alias}.organization_id = any(${orgs})))`);
  }
};
const link_unfurlUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const notification_digest_queue_resourceOptionsConfig = {
  executor: executor,
  name: "notification_digest_queue",
  identifier: "main.public.notification_digest_queue",
  from: notificationDigestQueueIdentifier,
  codec: notificationDigestQueueCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "notification_digest_queue"
    },
    tags: {
      behavior: "-*"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: [{
    attributes: ["id"],
    isPrimary: true
  }]
};
const notification_preferenceUniques = [{
  attributes: ["id"],
  isPrimary: true
}, {
  attributes: ["user_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const readerUserId = () => lambda(context(), ctx => ctx.observer?.id ?? null);
const key75 = $step => {
  const self = $step.placeholder(readerUserId(), TYPES.uuid);
  $step.where(sql`${$step.alias}.user_id = ${self}`);
};
const notification_preference_resourceOptionsConfig = {
  executor: executor,
  name: "notification_preference",
  identifier: "main.public.notification_preference",
  from: notificationPreferenceIdentifier,
  codec: notificationPreferenceCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "notification_preference"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: notification_preferenceUniques,
  selectAuth: key75
};
const postUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const post_resourceOptionsConfig = {
  executor: executor,
  name: "post",
  identifier: "main.public.post",
  from: postIdentifier,
  codec: postCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "post"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: postUniques,
  selectAuth: key7
};
const product_project_grant_resourceOptionsConfig = {
  executor: executor,
  name: "product_project_grant",
  identifier: "main.public.product_project_grant",
  from: productProjectGrantIdentifier,
  codec: productProjectGrantCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "product_project_grant"
    },
    tags: {
      behavior: "-*"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: [{
    attributes: ["id"],
    isPrimary: true
  }, {
    attributes: ["project_id", "product"],
    extensions: {
      tags: {
        __proto__: null,
        behavior: ["-update", "-delete"]
      }
    }
  }]
};
const product_task_request_resourceOptionsConfig = {
  executor: executor,
  name: "product_task_request",
  identifier: "main.public.product_task_request",
  from: productTaskRequestIdentifier,
  codec: productTaskRequestCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "product_task_request"
    },
    tags: {
      behavior: "-*"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: [{
    attributes: ["id"],
    isPrimary: true
  }, {
    attributes: ["grant_id", "idempotency_key"],
    extensions: {
      tags: {
        __proto__: null,
        behavior: ["-update", "-delete"]
      }
    }
  }]
};
const projectUniques = [{
  attributes: ["id"],
  isPrimary: true
}, {
  attributes: ["slug", "organization_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const project_resourceOptionsConfig = {
  executor: executor,
  name: "project",
  identifier: "main.public.project",
  from: projectIdentifier,
  codec: projectCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: projectUniques,
  selectAuth($step) {
    const orgs = $step.placeholder(readerOrgIds(), listOfCodec(TYPES.text));
    $step.where(sql`(${$step.alias}.organization_id = any(${orgs}) or ${$step.alias}.is_public) and not exists (select 1 from public.settings s where s.organization_id = ${$step.alias}.organization_id and s.deleted_at is not null)`);
  }
};
const project_columnUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const key77 = $step => {
  const orgs = $step.placeholder(readerOrgIds(), listOfCodec(TYPES.text));
  $step.where(sql`${$step.alias}.organization_id = any(${orgs})`);
};
const project_column_resourceOptionsConfig = {
  executor: executor,
  name: "project_column",
  identifier: "main.public.project_column",
  from: projectColumnIdentifier,
  codec: projectColumnCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_column"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: project_columnUniques,
  selectAuth: key77
};
const project_labelUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const project_label_resourceOptionsConfig = {
  executor: executor,
  name: "project_label",
  identifier: "main.public.project_label",
  from: projectLabelIdentifier,
  codec: projectLabelCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_label"
    },
    tags: {
      behavior: "-insert -update -delete"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: project_labelUniques,
  selectAuth: key77
};
const project_linkUniques = [{
  attributes: ["id"],
  isPrimary: true
}];
const project_link_resourceOptionsConfig = {
  executor: executor,
  name: "project_link",
  identifier: "main.public.project_link",
  from: projectLinkIdentifier,
  codec: projectLinkCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_link"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: project_linkUniques,
  selectAuth: key72
};
const project_media_resourceOptionsConfig = {
  executor: executor,
  name: "project_media",
  identifier: "main.public.project_media",
  from: projectMediaIdentifier,
  codec: projectMediaCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_media"
    },
    tags: {
      behavior: "-*"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: [{
    attributes: ["id"],
    isPrimary: true
  }]
};
const project_project_labelUniques = [{
  attributes: ["project_id", "project_label_id"],
  isPrimary: true
}];
const project_project_label_resourceOptionsConfig = {
  executor: executor,
  name: "project_project_label",
  identifier: "main.public.project_project_label",
  from: projectProjectLabelIdentifier,
  codec: projectProjectLabelCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "project_project_label"
    },
    tags: {
      behavior: "-insert -update -delete"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: project_project_labelUniques,
  selectAuth: key72
};
const settingsUniques = [{
  attributes: ["id"],
  isPrimary: true
}, {
  attributes: ["organization_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const taskUniques = [{
  attributes: ["id"],
  isPrimary: true
}, {
  attributes: ["project_id", "number"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const task_resourceOptionsConfig = {
  executor: executor,
  name: "task",
  identifier: "main.public.task",
  from: taskIdentifier,
  codec: taskCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "task"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: taskUniques,
  selectAuth: key72
};
const task_labelUniques = [{
  attributes: ["task_id", "label_id"],
  isPrimary: true
}, {
  attributes: ["task_id", "label_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const task_label_resourceOptionsConfig = {
  executor: executor,
  name: "task_label",
  identifier: "main.public.task_label",
  from: taskLabelIdentifier,
  codec: taskLabelCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "task_label"
    },
    tags: {
      behavior: "-update"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: task_labelUniques,
  selectAuth: key7
};
const userUniques = [{
  attributes: ["id"],
  isPrimary: true
}, {
  attributes: ["email"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}, {
  attributes: ["identity_provider_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const user_resourceOptionsConfig = {
  executor: executor,
  name: "user",
  identifier: "main.public.user",
  from: userIdentifier,
  codec: userCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "user"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: userUniques,
  selectAuth($step) {
    const self = $step.placeholder(readerUserId(), TYPES.uuid),
      tasks = visibleTaskIds($step),
      u = $step.alias;
    $step.where(sql`(${u}.id = ${self}
        or ${u}.id in (select t.author_id from public.task t where t.id in ${tasks})
        or ${u}.id in (select a.user_id from public.assignee a where a.task_id in ${tasks})
        or ${u}.id in (select po.author_id from public.post po where po.task_id in ${tasks})
        or ${u}.id in (select e.user_id from public.emoji e join public.post po on po.id = e.post_id where po.task_id in ${tasks}))`);
  }
};
const user_preferenceUniques = [{
  attributes: ["id"],
  isPrimary: true
}, {
  attributes: ["user_id", "project_id"],
  extensions: {
    tags: {
      __proto__: null,
      behavior: ["-update", "-delete"]
    }
  }
}];
const user_preference_resourceOptionsConfig = {
  executor: executor,
  name: "user_preference",
  identifier: "main.public.user_preference",
  from: userPreferenceIdentifier,
  codec: userPreferenceCodec,
  extensions: {
    pg: {
      serviceName: "main",
      schemaName: "public",
      name: "user_preference"
    },
    canSelect: true,
    canInsert: true,
    canUpdate: true,
    canDelete: true
  },
  uniques: user_preferenceUniques,
  selectAuth: key75
};
const registryConfig = {
  pgExecutors: {
    __proto__: null,
    main: executor
  },
  pgCodecs: {
    __proto__: null,
    uuid: TYPES.uuid,
    text: TYPES.text,
    textArray: LIST_TYPES.text,
    timestamptz: TYPES.timestamptz,
    int4: TYPES.int,
    jsonb: TYPES.jsonb,
    bool: TYPES.boolean,
    varchar: TYPES.varchar,
    timestamp: TYPES.timestamp,
    apiToken: apiTokenCodec,
    assignee: assigneeCodec,
    attachment: attachmentCodec,
    calendarFeedToken: calendarFeedTokenCodec,
    column: columnCodec,
    deletedIdentity: deletedIdentityCodec,
    emoji: emojiCodec,
    label: labelCodec,
    linkUnfurl: linkUnfurlCodec,
    notificationDigestQueue: notificationDigestQueueCodec,
    notificationPreference: notificationPreferenceCodec,
    post: postCodec,
    productProjectGrant: productProjectGrantCodec,
    productTaskRequest: productTaskRequestCodec,
    project: projectCodec,
    projectColumn: projectColumnCodec,
    projectLabel: projectLabelCodec,
    projectLink: projectLinkCodec,
    projectMedia: projectMediaCodec,
    projectProjectLabel: projectProjectLabelCodec,
    settings: settingsCodec,
    task: taskCodec,
    taskLabel: taskLabelCodec,
    user: userCodec,
    userPreference: userPreferenceCodec,
    wardenSyncQueue: wardenSyncQueueCodec,
    webhookDelivery: webhookDeliveryCodec,
    webhookEndpoint: webhookEndpointCodec
  },
  pgResources: {
    __proto__: null,
    api_token: {
      executor: executor,
      name: "api_token",
      identifier: "main.public.api_token",
      from: apiTokenIdentifier,
      codec: apiTokenCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "api_token"
        },
        tags: {
          behavior: "-*"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: [{
        attributes: ["id"],
        isPrimary: true
      }]
    },
    assignee: assignee_resourceOptionsConfig,
    attachment: attachment_resourceOptionsConfig,
    calendar_feed_token: calendar_feed_token_resourceOptionsConfig,
    column: column_resourceOptionsConfig,
    deleted_identity: {
      executor: executor,
      name: "deleted_identity",
      identifier: "main.public.deleted_identity",
      from: deletedIdentityIdentifier,
      codec: deletedIdentityCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "deleted_identity"
        },
        tags: {
          behavior: "-*"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: [{
        attributes: ["identity_hash"],
        isPrimary: true
      }]
    },
    emoji: emoji_resourceOptionsConfig,
    label: label_resourceOptionsConfig,
    link_unfurl: {
      executor: executor,
      name: "link_unfurl",
      identifier: "main.public.link_unfurl",
      from: linkUnfurlIdentifier,
      codec: linkUnfurlCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "link_unfurl"
        },
        tags: {
          behavior: "-insert -update -delete -connection -list -single"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: link_unfurlUniques
    },
    notification_digest_queue: notification_digest_queue_resourceOptionsConfig,
    notification_preference: notification_preference_resourceOptionsConfig,
    post: post_resourceOptionsConfig,
    product_project_grant: product_project_grant_resourceOptionsConfig,
    product_task_request: product_task_request_resourceOptionsConfig,
    project: project_resourceOptionsConfig,
    project_column: project_column_resourceOptionsConfig,
    project_label: project_label_resourceOptionsConfig,
    project_link: project_link_resourceOptionsConfig,
    project_media: project_media_resourceOptionsConfig,
    project_project_label: project_project_label_resourceOptionsConfig,
    settings: {
      executor: executor,
      name: "settings",
      identifier: "main.public.settings",
      from: settingsIdentifier,
      codec: settingsCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "settings"
        },
        tags: {
          behavior: "-insert -delete"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: settingsUniques,
      selectAuth: key77
    },
    task: task_resourceOptionsConfig,
    task_label: task_label_resourceOptionsConfig,
    user: user_resourceOptionsConfig,
    user_preference: user_preference_resourceOptionsConfig,
    warden_sync_queue: {
      executor: executor,
      name: "warden_sync_queue",
      identifier: "main.public.warden_sync_queue",
      from: wardenSyncQueueIdentifier,
      codec: wardenSyncQueueCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "warden_sync_queue"
        },
        tags: {
          behavior: "-*"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: [{
        attributes: ["id"],
        isPrimary: true
      }]
    },
    webhook_delivery: {
      executor: executor,
      name: "webhook_delivery",
      identifier: "main.public.webhook_delivery",
      from: webhookDeliveryIdentifier,
      codec: webhookDeliveryCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "webhook_delivery"
        },
        tags: {
          behavior: "-*"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: [{
        attributes: ["id"],
        isPrimary: true
      }]
    },
    webhook_endpoint: {
      executor: executor,
      name: "webhook_endpoint",
      identifier: "main.public.webhook_endpoint",
      from: webhookEndpointIdentifier,
      codec: webhookEndpointCodec,
      extensions: {
        pg: {
          serviceName: "main",
          schemaName: "public",
          name: "webhook_endpoint"
        },
        tags: {
          behavior: "-*"
        },
        canSelect: true,
        canInsert: true,
        canUpdate: true,
        canDelete: true
      },
      uniques: [{
        attributes: ["id"],
        isPrimary: true
      }]
    }
  },
  pgRelations: {
    __proto__: null,
    assignee: {
      __proto__: null,
      taskByMyTaskId: {
        localCodec: assigneeCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["task_id"],
        remoteAttributes: ["id"],
        isUnique: true,
        extensions: {
          tags: {
            backwardBehavior: "+filterBy"
          }
        }
      },
      userByMyUserId: {
        localCodec: assigneeCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["user_id"],
        remoteAttributes: ["id"],
        isUnique: true,
        extensions: {
          tags: {
            forwardBehavior: "+filterBy",
            behavior: ["+filterBy"]
          }
        }
      }
    },
    attachment: {
      __proto__: null,
      userByMyAuthorId: {
        localCodec: attachmentCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["author_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      postByMyPostId: {
        localCodec: attachmentCodec,
        remoteResourceOptions: post_resourceOptionsConfig,
        localAttributes: ["post_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      taskByMyTaskId: {
        localCodec: attachmentCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["task_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    calendarFeedToken: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: calendarFeedTokenCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      userByMyUserId: {
        localCodec: calendarFeedTokenCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["user_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    column: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: columnCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      tasksByTheirColumnId: {
        localCodec: columnCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["column_id"],
        isReferencee: true
      },
      productProjectGrantsByTheirColumnId: {
        localCodec: columnCodec,
        remoteResourceOptions: product_project_grant_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["column_id"],
        isReferencee: true
      }
    },
    emoji: {
      __proto__: null,
      postByMyPostId: {
        localCodec: emojiCodec,
        remoteResourceOptions: post_resourceOptionsConfig,
        localAttributes: ["post_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      userByMyUserId: {
        localCodec: emojiCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["user_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    label: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: labelCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      taskLabelsByTheirLabelId: {
        localCodec: labelCodec,
        remoteResourceOptions: task_label_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["label_id"],
        isReferencee: true
      }
    },
    notificationDigestQueue: {
      __proto__: null,
      userByMyUserId: {
        localCodec: notificationDigestQueueCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["user_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    notificationPreference: {
      __proto__: null,
      userByMyUserId: {
        localCodec: notificationPreferenceCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["user_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    post: {
      __proto__: null,
      userByMyAuthorId: {
        localCodec: postCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["author_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      taskByMyTaskId: {
        localCodec: postCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["task_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      emojisByTheirPostId: {
        localCodec: postCodec,
        remoteResourceOptions: emoji_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["post_id"],
        isReferencee: true
      },
      attachmentsByTheirPostId: {
        localCodec: postCodec,
        remoteResourceOptions: attachment_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["post_id"],
        isReferencee: true
      }
    },
    productProjectGrant: {
      __proto__: null,
      columnByMyColumnId: {
        localCodec: productProjectGrantCodec,
        remoteResourceOptions: column_resourceOptionsConfig,
        localAttributes: ["column_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      projectByMyProjectId: {
        localCodec: productProjectGrantCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      productTaskRequestsByTheirGrantId: {
        localCodec: productProjectGrantCodec,
        remoteResourceOptions: product_task_request_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["grant_id"],
        isReferencee: true
      }
    },
    productTaskRequest: {
      __proto__: null,
      productProjectGrantByMyGrantId: {
        localCodec: productTaskRequestCodec,
        remoteResourceOptions: product_project_grant_resourceOptionsConfig,
        localAttributes: ["grant_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      taskByMyTaskId: {
        localCodec: productTaskRequestCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["task_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    project: {
      __proto__: null,
      projectColumnByMyProjectColumnId: {
        localCodec: projectCodec,
        remoteResourceOptions: project_column_resourceOptionsConfig,
        localAttributes: ["project_column_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      columnsByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: column_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      tasksByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true,
        extensions: {
          tags: {
            forwardBehavior: "+filterBy"
          }
        }
      },
      labelsByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: label_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      userPreferencesByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: user_preference_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      projectProjectLabelsByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: project_project_label_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      projectLinksByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: project_link_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      calendarFeedTokensByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: calendar_feed_token_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      projectMediaByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: project_media_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      },
      productProjectGrantsByTheirProjectId: {
        localCodec: projectCodec,
        remoteResourceOptions: product_project_grant_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_id"],
        isReferencee: true
      }
    },
    projectColumn: {
      __proto__: null,
      projectsByTheirProjectColumnId: {
        localCodec: projectColumnCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_column_id"],
        isReferencee: true
      }
    },
    projectLabel: {
      __proto__: null,
      projectProjectLabelsByTheirProjectLabelId: {
        localCodec: projectLabelCodec,
        remoteResourceOptions: project_project_label_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["project_label_id"],
        isReferencee: true
      }
    },
    projectLink: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: projectLinkCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    projectMedia: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: projectMediaCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    projectProjectLabel: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: projectProjectLabelCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      projectLabelByMyProjectLabelId: {
        localCodec: projectProjectLabelCodec,
        remoteResourceOptions: project_label_resourceOptionsConfig,
        localAttributes: ["project_label_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    },
    task: {
      __proto__: null,
      userByMyAuthorId: {
        localCodec: taskCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["author_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      columnByMyColumnId: {
        localCodec: taskCodec,
        remoteResourceOptions: column_resourceOptionsConfig,
        localAttributes: ["column_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      projectByMyProjectId: {
        localCodec: taskCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true,
        extensions: {
          tags: {
            forwardBehavior: "+filterBy",
            behavior: ["+filterBy"]
          }
        }
      },
      assigneesByTheirTaskId: {
        localCodec: taskCodec,
        remoteResourceOptions: assignee_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["task_id"],
        isReferencee: true,
        extensions: {
          tags: {
            backwardBehavior: "+filterBy",
            behavior: ["+filterBy"]
          }
        }
      },
      postsByTheirTaskId: {
        localCodec: taskCodec,
        remoteResourceOptions: post_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["task_id"],
        isReferencee: true
      },
      taskLabelsByTheirTaskId: {
        localCodec: taskCodec,
        remoteResourceOptions: task_label_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["task_id"],
        isReferencee: true,
        extensions: {
          tags: {
            backwardBehavior: "+filterBy",
            behavior: ["+filterBy"]
          }
        }
      },
      attachmentsByTheirTaskId: {
        localCodec: taskCodec,
        remoteResourceOptions: attachment_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["task_id"],
        isReferencee: true
      },
      productTaskRequestsByTheirTaskId: {
        localCodec: taskCodec,
        remoteResourceOptions: product_task_request_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["task_id"],
        isReferencee: true
      }
    },
    taskLabel: {
      __proto__: null,
      labelByMyLabelId: {
        localCodec: taskLabelCodec,
        remoteResourceOptions: label_resourceOptionsConfig,
        localAttributes: ["label_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      taskByMyTaskId: {
        localCodec: taskLabelCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["task_id"],
        remoteAttributes: ["id"],
        isUnique: true,
        extensions: {
          tags: {
            backwardBehavior: "+filterBy"
          }
        }
      }
    },
    user: {
      __proto__: null,
      assigneesByTheirUserId: {
        localCodec: userCodec,
        remoteResourceOptions: assignee_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["user_id"],
        isReferencee: true,
        extensions: {
          tags: {
            forwardBehavior: "+filterBy"
          }
        }
      },
      postsByTheirAuthorId: {
        localCodec: userCodec,
        remoteResourceOptions: post_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["author_id"],
        isReferencee: true
      },
      tasksByTheirAuthorId: {
        localCodec: userCodec,
        remoteResourceOptions: task_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["author_id"],
        isReferencee: true
      },
      userPreferencesByTheirUserId: {
        localCodec: userCodec,
        remoteResourceOptions: user_preference_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["user_id"],
        isReferencee: true
      },
      emojisByTheirUserId: {
        localCodec: userCodec,
        remoteResourceOptions: emoji_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["user_id"],
        isReferencee: true
      },
      attachmentsByTheirAuthorId: {
        localCodec: userCodec,
        remoteResourceOptions: attachment_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["author_id"],
        isReferencee: true
      },
      notificationPreferenceByTheirUserId: {
        localCodec: userCodec,
        remoteResourceOptions: notification_preference_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["user_id"],
        isUnique: true,
        isReferencee: true
      },
      notificationDigestQueuesByTheirUserId: {
        localCodec: userCodec,
        remoteResourceOptions: notification_digest_queue_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["user_id"],
        isReferencee: true
      },
      calendarFeedTokensByTheirUserId: {
        localCodec: userCodec,
        remoteResourceOptions: calendar_feed_token_resourceOptionsConfig,
        localAttributes: ["id"],
        remoteAttributes: ["user_id"],
        isReferencee: true
      }
    },
    userPreference: {
      __proto__: null,
      projectByMyProjectId: {
        localCodec: userPreferenceCodec,
        remoteResourceOptions: project_resourceOptionsConfig,
        localAttributes: ["project_id"],
        remoteAttributes: ["id"],
        isUnique: true
      },
      userByMyUserId: {
        localCodec: userPreferenceCodec,
        remoteResourceOptions: user_resourceOptionsConfig,
        localAttributes: ["user_id"],
        remoteAttributes: ["id"],
        isUnique: true
      }
    }
  }
};
const registry = makeRegistry(registryConfig);
const spec_resource_assigneePgResource = registry.pgResources["assignee"];
const nodeIdHandler_Assignee = makeTableNodeIdHandler({
  typeName: "Assignee",
  identifier: "Assignee",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_assigneePgResource,
  pk: assigneeUniques[0].attributes
});
const spec_resource_attachmentPgResource = registry.pgResources["attachment"];
const nodeIdHandler_Attachment = makeTableNodeIdHandler({
  typeName: "Attachment",
  identifier: "Attachment",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_attachmentPgResource,
  pk: attachmentUniques[0].attributes
});
const spec_resource_columnPgResource = registry.pgResources["column"];
const nodeIdHandler_Column = makeTableNodeIdHandler({
  typeName: "Column",
  identifier: "Column",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_columnPgResource,
  pk: columnUniques[0].attributes
});
const spec_resource_emojiPgResource = registry.pgResources["emoji"];
const nodeIdHandler_Emoji = makeTableNodeIdHandler({
  typeName: "Emoji",
  identifier: "Emoji",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_emojiPgResource,
  pk: emojiUniques[0].attributes
});
const spec_resource_labelPgResource = registry.pgResources["label"];
const nodeIdHandler_Label = makeTableNodeIdHandler({
  typeName: "Label",
  identifier: "Label",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_labelPgResource,
  pk: labelUniques[0].attributes
});
const spec_resource_link_unfurlPgResource = registry.pgResources["link_unfurl"];
const nodeIdHandler_LinkUnfurl = makeTableNodeIdHandler({
  typeName: "LinkUnfurl",
  identifier: "LinkUnfurl",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_link_unfurlPgResource,
  pk: link_unfurlUniques[0].attributes
});
const spec_resource_notification_preferencePgResource = registry.pgResources["notification_preference"];
const nodeIdHandler_NotificationPreference = makeTableNodeIdHandler({
  typeName: "NotificationPreference",
  identifier: "NotificationPreference",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_notification_preferencePgResource,
  pk: notification_preferenceUniques[0].attributes
});
const spec_resource_postPgResource = registry.pgResources["post"];
const nodeIdHandler_Post = makeTableNodeIdHandler({
  typeName: "Post",
  identifier: "Post",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_postPgResource,
  pk: postUniques[0].attributes
});
const spec_resource_projectPgResource = registry.pgResources["project"];
const nodeIdHandler_Project = makeTableNodeIdHandler({
  typeName: "Project",
  identifier: "Project",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_projectPgResource,
  pk: projectUniques[0].attributes
});
const spec_resource_project_columnPgResource = registry.pgResources["project_column"];
const nodeIdHandler_ProjectColumn = makeTableNodeIdHandler({
  typeName: "ProjectColumn",
  identifier: "ProjectColumn",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_project_columnPgResource,
  pk: project_columnUniques[0].attributes
});
const spec_resource_project_labelPgResource = registry.pgResources["project_label"];
const nodeIdHandler_ProjectLabel = makeTableNodeIdHandler({
  typeName: "ProjectLabel",
  identifier: "ProjectLabel",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_project_labelPgResource,
  pk: project_labelUniques[0].attributes
});
const spec_resource_project_linkPgResource = registry.pgResources["project_link"];
const nodeIdHandler_ProjectLink = makeTableNodeIdHandler({
  typeName: "ProjectLink",
  identifier: "ProjectLink",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_project_linkPgResource,
  pk: project_linkUniques[0].attributes
});
const spec_resource_project_project_labelPgResource = registry.pgResources["project_project_label"];
const nodeIdHandler_ProjectProjectLabel = makeTableNodeIdHandler({
  typeName: "ProjectProjectLabel",
  identifier: "ProjectProjectLabel",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_project_project_labelPgResource,
  pk: project_project_labelUniques[0].attributes
});
const spec_resource_settingsPgResource = registry.pgResources["settings"];
const nodeIdHandler_Setting = makeTableNodeIdHandler({
  typeName: "Setting",
  identifier: "Setting",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_settingsPgResource,
  pk: settingsUniques[0].attributes
});
const spec_resource_taskPgResource = registry.pgResources["task"];
const nodeIdHandler_Task = makeTableNodeIdHandler({
  typeName: "Task",
  identifier: "Task",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_taskPgResource,
  pk: taskUniques[0].attributes
});
const spec_resource_task_labelPgResource = registry.pgResources["task_label"];
const nodeIdHandler_TaskLabel = makeTableNodeIdHandler({
  typeName: "TaskLabel",
  identifier: "TaskLabel",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_task_labelPgResource,
  pk: task_labelUniques[0].attributes
});
const spec_resource_userPgResource = registry.pgResources["user"];
const nodeIdHandler_User = makeTableNodeIdHandler({
  typeName: "User",
  identifier: "User",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_userPgResource,
  pk: userUniques[0].attributes
});
const spec_resource_user_preferencePgResource = registry.pgResources["user_preference"];
const nodeIdHandler_UserPreference = makeTableNodeIdHandler({
  typeName: "UserPreference",
  identifier: "UserPreference",
  nodeIdCodec: base64JSONNodeIdCodec,
  resource: spec_resource_user_preferencePgResource,
  pk: user_preferenceUniques[0].attributes
});
const nodeIdHandlerByTypeName = {
  __proto__: null,
  Query: {
    typeName: "Query",
    codec: rawNodeIdCodec,
    match(specifier) {
      return specifier === "query";
    },
    getIdentifiers(_value) {
      return [];
    },
    getSpec() {
      return "irrelevant";
    },
    get() {
      return constant(EMPTY_OBJECT);
    },
    plan() {
      return constant`query`;
    }
  },
  Assignee: nodeIdHandler_Assignee,
  Attachment: nodeIdHandler_Attachment,
  Column: nodeIdHandler_Column,
  Emoji: nodeIdHandler_Emoji,
  Label: nodeIdHandler_Label,
  LinkUnfurl: nodeIdHandler_LinkUnfurl,
  NotificationPreference: nodeIdHandler_NotificationPreference,
  Post: nodeIdHandler_Post,
  Project: nodeIdHandler_Project,
  ProjectColumn: nodeIdHandler_ProjectColumn,
  ProjectLabel: nodeIdHandler_ProjectLabel,
  ProjectLink: nodeIdHandler_ProjectLink,
  ProjectProjectLabel: nodeIdHandler_ProjectProjectLabel,
  Setting: nodeIdHandler_Setting,
  Task: nodeIdHandler_Task,
  TaskLabel: nodeIdHandler_TaskLabel,
  User: nodeIdHandler_User,
  UserPreference: nodeIdHandler_UserPreference
};
const decodeNodeId = makeDecodeNodeId(Object.values(nodeIdHandlerByTypeName));
function findTypeNameMatch(specifier) {
  if (!specifier) return null;
  for (const [typeName, typeSpec] of Object.entries(nodeIdHandlerByTypeName)) {
    const value = specifier[typeSpec.codec.name];
    if (value != null && typeSpec.match(value)) return typeName;
  }
  console.warn(`Could not find a type that matched the specifier '${inspect(specifier)}'`);
  return null;
}
const nodeIdCodecs = {
  __proto__: null,
  raw: rawNodeIdCodec,
  base64JSON: base64JSONNodeIdCodec,
  pipeString: {
    name: "pipeString",
    encode: markSyncAndSafe(function pipeStringEncode(value) {
      return Array.isArray(value) ? value.join("|") : null;
    }),
    decode: markSyncAndSafe(function pipeStringDecode(value) {
      return typeof value === "string" ? value.split("|") : null;
    })
  }
};
const Assignee_userIdPlan = $record => {
  return $record.get("user_id");
};
const Assignee_taskIdPlan = $record => {
  return $record.get("task_id");
};
const Assignee_createdAtPlan = $record => {
  return $record.get("created_at");
};
const Assignee_updatedAtPlan = $record => {
  return $record.get("updated_at");
};
const Assignee_deletedAtPlan = $record => {
  return $record.get("deleted_at");
};
const Assignee_taskPlan = $record => spec_resource_taskPgResource.get({
  id: $record.get("task_id")
});
const Assignee_userPlan = $record => spec_resource_userPgResource.get({
  id: $record.get("user_id")
});
function toString(value) {
  return "" + value;
}
const coerce = string => {
  if (!/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(string)) throw new GraphQLError("Invalid UUID, expected 32 hexadecimal characters, optionally with hyphens");
  return string;
};
const Task_rowIdPlan = $record => {
  return $record.get("id");
};
const Task_authorIdPlan = $record => {
  return $record.get("author_id");
};
const Task_columnIndexPlan = $record => {
  return $record.get("column_index");
};
const Task_projectIdPlan = $record => {
  return $record.get("project_id");
};
const Task_authorPlan = $record => spec_resource_userPgResource.get({
  id: $record.get("author_id")
});
const Task_projectPlan = $record => spec_resource_projectPgResource.get({
  id: $record.get("project_id")
});
function applyFirstArg(_, $connection, arg) {
  $connection.setFirst(arg.getRaw());
}
function applyLastArg(_, $connection, val) {
  $connection.setLast(val.getRaw());
}
function applyOffsetArg(_, $connection, val) {
  $connection.setOffset(val.getRaw());
}
function applyBeforeArg(_, $connection, val) {
  $connection.setBefore(val.getRaw());
}
function applyAfterArg(_, $connection, val) {
  $connection.setAfter(val.getRaw());
}
function qbWhereBuilder(qb) {
  return qb.whereBuilder();
}
const applyConditionArgToConnection = (_condition, $connection, arg) => {
  const $select = $connection.getSubplan();
  arg.apply($select, qbWhereBuilder);
};
function isEmpty(o) {
  return typeof o === "object" && o !== null && Object.keys(o).length === 0;
}
function assertAllowed(value, mode) {
  if (mode === "object" && !true && isEmpty(value)) throw Object.assign(Error("Empty objects are forbidden in filter argument input."), {});
  if (mode === "list" && !true) {
    const arr = value;
    if (arr) {
      const l = arr.length;
      for (let i = 0; i < l; i++) if (isEmpty(arr[i])) throw Object.assign(Error("Empty objects are forbidden in filter argument input."), {});
    }
  }
  if (!true && value === null) throw Object.assign(Error("Null literals are forbidden in filter argument input."), {});
}
function Task_assigneesfilterApplyPlan(_, $connection, fieldArg) {
  const $pgSelect = $connection.getSubplan();
  fieldArg.apply($pgSelect, (queryBuilder, value) => {
    assertAllowed(value, "object");
    if (value == null) return;
    const condition = new PgCondition(queryBuilder);
    return condition;
  });
}
function applyOrderByArgToConnection(parent, $connection, value) {
  const $select = $connection.getSubplan();
  value.apply($select);
}
const totalCountConnectionPlan = $connection => $connection.cloneSubplanWithoutPagination("aggregate").singleAsRecord().select(sql`count(*)`, TYPES.bigint, !1);
function pgAggregatesCloneSubplanWithoutPaginationSingle($connection) {
  return $connection.cloneSubplanWithoutPagination("aggregate").single();
}
function pgAggregateCloneSubplanWithoutPaginationAsAggregate($connection) {
  return $connection.cloneSubplanWithoutPagination("aggregate");
}
function pgAggregatesApplyGroupedAggregate(_$parent, $pgSelect, input) {
  return input.apply($pgSelect);
}
function pgAggregatesApplyConditionsToGroupedAggregates(_$parent, $pgSelect, input) {
  return input.apply($pgSelect, queryBuilder => queryBuilder.havingBuilder());
}
const pgAggregatesPlanKeys = $pgSelectSingle => {
  const $groupDetails = $pgSelectSingle.getClassStep().getGroupDetails();
  return lambda([$groupDetails, $pgSelectSingle], ([groupDetails, item]) => {
    if (groupDetails.indicies.length === 0 || item == null) return null;else return groupDetails.indicies.map(({
      index
    }) => item[index]);
  });
};
function AssigneeAggregates_keysPlan($pgSelectSingle) {
  return pgAggregatesPlanKeys($pgSelectSingle);
}
function pgAggregatesPlanAggregates($pgSelectSingle) {
  return $pgSelectSingle;
}
const pgAggregatesPlanAggregateAttribute = (attributeCodec, attributeName, codec, spec, $pgSelectSingle) => {
  const sqlAttribute = sql.fragment`${$pgSelectSingle.getClassStep().alias}.${sql.identifier(attributeName)}`,
    sqlAggregate = spec.sqlAggregateWrap(sqlAttribute, attributeCodec);
  return $pgSelectSingle.select(sqlAggregate, codec);
};
const dataTypeToAggregateTypeMap = {};
const pgAggregateSpec_distinctCount = {
  id: "distinctCount",
  humanLabel: "distinct count",
  HumanLabel: "Distinct count",
  isSuitableType() {
    return !0;
  },
  sqlAggregateWrap(sqlFrag) {
    return sql`count(distinct ${sqlFrag})`;
  },
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap[oid] : null) ?? TYPES.bigint;
  }
};
function AssigneeDistinctCountAggregates_userIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "user_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function AssigneeDistinctCountAggregates_taskIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "task_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function AssigneeDistinctCountAggregates_createdAtPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.timestamptz, "created_at", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function AssigneeDistinctCountAggregates_updatedAtPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.timestamptz, "updated_at", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
const applyGroupByAttribute = (attributeName, attrCodec, qb) => {
  qb.groupBy({
    fragment: sql.fragment`${qb.alias}.${sql.identifier(attributeName)}`,
    codec: attrCodec
  });
};
function AssigneeGroupBy_USER_IDApply($pgSelect) {
  applyGroupByAttribute("user_id", TYPES.uuid, $pgSelect);
}
function AssigneeGroupBy_TASK_IDApply($pgSelect) {
  applyGroupByAttribute("task_id", TYPES.uuid, $pgSelect);
}
function AssigneeGroupBy_CREATED_ATApply($pgSelect) {
  applyGroupByAttribute("created_at", TYPES.timestamptz, $pgSelect);
}
const pgAggregateGroupBySpec_truncated_to_hour_isSuitableType = codec => codec === TYPES.timestamp || codec === TYPES.timestamptz;
const pgAggregateGroupBySpec_truncated_to_hour = {
  id: "truncated-to-hour",
  isSuitableType: pgAggregateGroupBySpec_truncated_to_hour_isSuitableType,
  sqlWrap(sqlFrag) {
    return sql`date_trunc('hour', ${sqlFrag})`;
  },
  sqlWrapCodec(codec) {
    return codec;
  }
};
const applyGroupByAggregateSpec = (aggregateGroupBySpec, attributeName, attrCodec, qb) => {
  qb.groupBy({
    fragment: aggregateGroupBySpec.sqlWrap(sql`${qb.alias}.${sql.identifier(attributeName)}`),
    codec: aggregateGroupBySpec.sqlWrapCodec(attrCodec)
  });
};
function AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply(qb) {
  applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_hour, "created_at", TYPES.timestamptz, qb);
}
const pgAggregateGroupBySpec_truncated_to_day = {
  id: "truncated-to-day",
  isSuitableType: pgAggregateGroupBySpec_truncated_to_hour_isSuitableType,
  sqlWrap(sqlFrag) {
    return sql`date_trunc('day', ${sqlFrag})`;
  },
  sqlWrapCodec(codec) {
    return codec;
  }
};
function AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply(qb) {
  applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_day, "created_at", TYPES.timestamptz, qb);
}
function AssigneeGroupBy_UPDATED_ATApply($pgSelect) {
  applyGroupByAttribute("updated_at", TYPES.timestamptz, $pgSelect);
}
function AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply(qb) {
  applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_hour, "updated_at", TYPES.timestamptz, qb);
}
function AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply(qb) {
  applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_day, "updated_at", TYPES.timestamptz, qb);
}
function pgAggregatesApplyAnd($where) {
  return $where;
}
const AssigneeHavingInput_ORApply = $where => new PgOrFilter($where);
function pgAggregatesPlanAggregatesField($having) {
  return $having;
}
const isIntervalLike = codec => !!codec.extensions?.isIntervalLike;
const isNumberLike = codec => !!codec.extensions?.isNumberLike;
const pgAggregateSpec_sum_isSuitableType = codec => isIntervalLike(codec) || isNumberLike(codec);
const dataTypeToAggregateTypeMap2 = {
  "20": TYPES.numeric,
  "21": TYPES.bigint,
  "23": TYPES.bigint,
  "700": TYPES.float4,
  "701": TYPES.float,
  "790": TYPES.money,
  "1186": TYPES.interval
};
const pgAggregateSpec_sum = {
  id: "sum",
  humanLabel: "sum",
  HumanLabel: "Sum",
  isSuitableType: pgAggregateSpec_sum_isSuitableType,
  sqlAggregateWrap(sqlFrag) {
    return sql`coalesce(sum(${sqlFrag}), '0')`;
  },
  isNonNull: true,
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap2[oid] : null) ?? TYPES.numeric;
  }
};
const pgAggregatesApplyAttributeFilter = (aggregateSpec, attribute, attributeName, $having) => {
  const attributeExpression = sql.fragment`${$having.alias}.${sql.identifier(attributeName)}`,
    aggregateExpression = aggregateSpec.sqlAggregateWrap(attributeExpression, attribute.codec);
  return new PgBooleanFilter($having, aggregateExpression);
};
const infix = () => sql.fragment`=`;
const pgAggregatesApplyHavingBinaryOperation = (codec, infix, $booleanFilter, input) => {
  if (input == null) return;
  $booleanFilter.having(sql`(${sql.parens($booleanFilter.expression)} ${infix()} ${sqlValueWithCodec(input, codec)})`);
};
const infix2 = () => sql.fragment`<>`;
const infix3 = () => sql.fragment`>`;
const infix4 = () => sql.fragment`>=`;
const infix5 = () => sql.fragment`<`;
const infix6 = () => sql.fragment`<=`;
const pgAggregateSpec_min = {
  id: "min",
  humanLabel: "minimum",
  HumanLabel: "Minimum",
  isSuitableType: pgAggregateSpec_sum_isSuitableType,
  sqlAggregateWrap(sqlFrag) {
    return sql`min(${sqlFrag})`;
  }
};
const pgAggregateSpec_max = {
  id: "max",
  humanLabel: "maximum",
  HumanLabel: "Maximum",
  isSuitableType: pgAggregateSpec_sum_isSuitableType,
  sqlAggregateWrap(sqlFrag) {
    return sql`max(${sqlFrag})`;
  }
};
const dataTypeToAggregateTypeMap3 = {
  "20": TYPES.numeric,
  "21": TYPES.numeric,
  "23": TYPES.numeric,
  "700": TYPES.float,
  "701": TYPES.float,
  "1186": TYPES.interval,
  "1700": TYPES.numeric
};
const pgAggregateSpec_average = {
  id: "average",
  humanLabel: "mean average",
  HumanLabel: "Mean average",
  isSuitableType: pgAggregateSpec_sum_isSuitableType,
  sqlAggregateWrap(sqlFrag) {
    return sql`avg(${sqlFrag})`;
  },
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap3[oid] : null) ?? TYPES.numeric;
  }
};
const dataTypeToAggregateTypeMap4 = {
  "700": TYPES.float,
  "701": TYPES.float
};
const pgAggregateSpec_stddevSample = {
  id: "stddevSample",
  humanLabel: "sample standard deviation",
  HumanLabel: "Sample standard deviation",
  isSuitableType: isNumberLike,
  sqlAggregateWrap(sqlFrag) {
    return sql`stddev_samp(${sqlFrag})`;
  },
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap4[oid] : null) ?? TYPES.numeric;
  }
};
const dataTypeToAggregateTypeMap5 = {
  "700": TYPES.float,
  "701": TYPES.float
};
const pgAggregateSpec_stddevPopulation = {
  id: "stddevPopulation",
  humanLabel: "population standard deviation",
  HumanLabel: "Population standard deviation",
  isSuitableType: isNumberLike,
  sqlAggregateWrap(sqlFrag) {
    return sql`stddev_pop(${sqlFrag})`;
  },
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap5[oid] : null) ?? TYPES.numeric;
  }
};
const dataTypeToAggregateTypeMap6 = {
  "700": TYPES.float,
  "701": TYPES.float
};
const pgAggregateSpec_varianceSample = {
  id: "varianceSample",
  humanLabel: "sample variance",
  HumanLabel: "Sample variance",
  isSuitableType: isNumberLike,
  sqlAggregateWrap(sqlFrag) {
    return sql`var_samp(${sqlFrag})`;
  },
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap6[oid] : null) ?? TYPES.numeric;
  }
};
const dataTypeToAggregateTypeMap7 = {
  "700": TYPES.float,
  "701": TYPES.float
};
const pgAggregateSpec_variancePopulation = {
  id: "variancePopulation",
  humanLabel: "population variance",
  HumanLabel: "Population variance",
  isSuitableType: isNumberLike,
  sqlAggregateWrap(sqlFrag) {
    return sql`var_pop(${sqlFrag})`;
  },
  pgTypeCodecModifier(codec) {
    const oid = codec.extensions?.oid;
    return (oid ? dataTypeToAggregateTypeMap7[oid] : null) ?? TYPES.numeric;
  }
};
function applyAttributeCondition(attributeName, attributeCodec, $condition, val) {
  $condition.where({
    type: "attribute",
    attribute: attributeName,
    callback(expression) {
      return val === null ? sql`${expression} is null` : sql`${expression} = ${sqlValueWithCodec(val, attributeCodec)}`;
    }
  });
}
const AssigneeCondition_userIdApply = ($condition, val) => applyAttributeCondition("user_id", TYPES.uuid, $condition, val);
const AssigneeCondition_taskIdApply = ($condition, val) => applyAttributeCondition("task_id", TYPES.uuid, $condition, val);
const AssigneeCondition_createdAtApply = ($condition, val) => applyAttributeCondition("created_at", TYPES.timestamptz, $condition, val);
const AssigneeCondition_updatedAtApply = ($condition, val) => applyAttributeCondition("updated_at", TYPES.timestamptz, $condition, val);
const decodeNodeId_user = makeDecodeNodeIdRuntime([nodeIdHandler_User]);
const getIdentifiersFromSpecifier1 = (handler, specifier) => {
  if (specifier == null) return null;
  const value = specifier?.[handler.codec.name];
  if (value != null ? handler.match(value) : !1) return handler.getIdentifiers(value);
  return null;
};
const getIdentifiers_user = nodeId => getIdentifiersFromSpecifier1(nodeIdHandler_User, decodeNodeId_user(nodeId));
const localAttributeCodecs_assignee_userByMyUserId = [TYPES.uuid];
const pgConditionApplyNodeId = (getIdentifiers, localAttributeCodecs, localAttributes, typeName, condition, nodeId) => {
  if (nodeId === void 0) return;else if (nodeId === null) {
    for (const localName of localAttributes) condition.where({
      type: "attribute",
      attribute: localName,
      callback(expression) {
        return sql`${expression} is null`;
      }
    });
    return;
  } else if (typeof nodeId !== "string") throw Error(`Invalid node identifier for '${typeName}'; expected string`);else {
    const identifiers = getIdentifiers(nodeId);
    if (identifiers == null) throw Error(`Invalid node identifier for '${typeName}'`);
    for (let i = 0; i < 1; i++) {
      const localName = localAttributes[i],
        value = identifiers[i];
      if (value == null) condition.where({
        type: "attribute",
        attribute: localName,
        callback(expression) {
          return sql`${expression} is null`;
        }
      });else {
        const codec = localAttributeCodecs[i],
          sqlRemoteValue = sqlValueWithCodec(value, codec);
        condition.where({
          type: "attribute",
          attribute: localName,
          callback(expression) {
            return sql`${expression} = ${sqlRemoteValue}`;
          }
        });
      }
    }
  }
};
const pgConnectionFilterApplyAttribute = (fieldName, attributeName, attribute, queryBuilder, value) => {
  if (value === void 0) return;
  if (!true && isEmpty(value)) throw Object.assign(Error("Empty objects are forbidden in filter argument input."), {});
  if (!true && value === null) throw Object.assign(Error("Null literals are forbidden in filter argument input."), {});
  const condition = new PgCondition(queryBuilder);
  condition.extensions.pgFilterAttribute = {
    fieldName,
    attributeName,
    attribute
  };
  return condition;
};
const pgConnectionFilterApplySingleRelation = (foreignTable, foreignTableExpression, localAttributes, remoteAttributes, $where, value) => {
  assertAllowed(value, "object");
  if (value == null) return;
  const $subQuery = $where.existsPlan({
    tableExpression: foreignTableExpression,
    alias: foreignTable.name
  });
  localAttributes.forEach((localAttribute, i) => {
    const remoteAttribute = remoteAttributes[i];
    $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
  });
  $subQuery.ignoreUnlessAmended();
  return $subQuery;
};
function AssigneeFilter_andApply($where, value) {
  assertAllowed(value, "list");
  if (value == null) return;
  return $where.andPlan();
}
function AssigneeFilter_orApply($where, value) {
  assertAllowed(value, "list");
  if (value == null) return;
  const $or = $where.orPlan();
  return () => $or.andPlan();
}
function AssigneeFilter_notApply($where, value) {
  assertAllowed(value, "object");
  if (value == null) return;
  return $where.notPlan().andPlan();
}
const pgConnectionFilterApplyFromOperator = (fieldName, resolve, resolveInput, resolveInputCodec, resolveSqlIdentifier, resolveSqlValue, $where, value) => {
  if (!$where.extensions?.pgFilterAttribute) throw Error("Planning error: expected 'pgFilterAttribute' to be present on the $where plan's extensions; your extensions to `postgraphile-plugin-connection-filter` does not implement the required interfaces.");
  if (value === void 0) return;
  const {
      fieldName: parentFieldName,
      attributeName,
      attribute,
      codec,
      expression
    } = $where.extensions.pgFilterAttribute,
    sourceAlias = attribute ? attribute.expression ? attribute.expression($where.alias) : sql`${$where.alias}.${sql.identifier(attributeName)}` : expression ? expression : $where.alias,
    sourceCodec = codec ?? attribute.codec,
    [sqlIdentifier, identifierCodec] = resolveSqlIdentifier ? resolveSqlIdentifier(sourceAlias, sourceCodec) : [sourceAlias, sourceCodec];
  if (value === null) return;
  if (!true && value === null) throw Object.assign(Error("Null literals are forbidden in filter argument input."), {});
  const resolvedInput = resolveInput ? resolveInput(value) : value,
    inputCodec = resolveInputCodec ? resolveInputCodec(codec ?? attribute.codec) : codec ?? attribute.codec,
    sqlValue = resolveSqlValue ? resolveSqlValue($where, value, inputCodec) : sqlValueWithCodec(resolvedInput, inputCodec),
    fragment = resolve(sqlIdentifier, sqlValue, value, $where, {
      fieldName: parentFieldName ?? null,
      operatorName: fieldName
    });
  $where.where(fragment);
};
const resolveIsNull = (i, _v, input) => sql`${i} ${input ? sql`IS NULL` : sql`IS NOT NULL`}`;
const resolveBoolean = () => TYPES.boolean;
const resolveSqlValue_null = () => sql.null;
function pgAggregatesApply_isNull($where, value) {
  return pgConnectionFilterApplyFromOperator("isNull", resolveIsNull, undefined, resolveBoolean, undefined, resolveSqlValue_null, $where, value);
}
const resolveEquality = (i, v) => sql`${i} = ${v}`;
const forceTextTypesSensitive = [TYPES.citext, TYPES.char, TYPES.bpchar];
function resolveDomains(c) {
  let current = c;
  while (current.domainOfCodec) current = current.domainOfCodec;
  return current;
}
function resolveInputCodecSensitive(c) {
  if (c.arrayOfCodec) {
    if (forceTextTypesSensitive.includes(resolveDomains(c.arrayOfCodec))) return listOfCodec(TYPES.text, {
      extensions: {
        listItemNonNull: c.extensions?.listItemNonNull
      }
    });
    return c;
  } else {
    if (forceTextTypesSensitive.includes(resolveDomains(c))) return TYPES.text;
    return c;
  }
}
function resolveSqlIdentifierSensitive(identifier, c) {
  if (c.arrayOfCodec && forceTextTypesSensitive.includes(resolveDomains(c.arrayOfCodec))) return [sql`(${identifier})::text[]`, listOfCodec(TYPES.text, {
    extensions: {
      listItemNonNull: c.extensions?.listItemNonNull
    }
  })];else if (forceTextTypesSensitive.includes(resolveDomains(c))) return [sql`(${identifier})::text`, TYPES.text];else return [identifier, c];
}
function pgAggregatesApply_equalTo($where, value) {
  return pgConnectionFilterApplyFromOperator("equalTo", resolveEquality, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveInequality = (i, v) => sql`${i} <> ${v}`;
function pgAggregatesApply_notEqualTo($where, value) {
  return pgConnectionFilterApplyFromOperator("notEqualTo", resolveInequality, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveDistinct = (i, v) => sql`${i} IS DISTINCT FROM ${v}`;
function pgAggregatesApply_distinctFrom($where, value) {
  return pgConnectionFilterApplyFromOperator("distinctFrom", resolveDistinct, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveNotDistinct = (i, v) => sql`${i} IS NOT DISTINCT FROM ${v}`;
function pgAggregatesApply_notDistinctFrom($where, value) {
  return pgConnectionFilterApplyFromOperator("notDistinctFrom", resolveNotDistinct, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveEqualsAny = (i, v) => sql`${i} = ANY(${v})`;
function resolveArrayInputCodecSensitive(c) {
  if (forceTextTypesSensitive.includes(resolveDomains(c))) return listOfCodec(TYPES.text, {
    extensions: {
      listItemNonNull: !0
    }
  });else return listOfCodec(c, {
    extensions: {
      listItemNonNull: !0
    }
  });
}
function pgAggregatesApply_in($where, value) {
  return pgConnectionFilterApplyFromOperator("in", resolveEqualsAny, undefined, resolveArrayInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveInequalAll = (i, v) => sql`${i} <> ALL(${v})`;
function pgAggregatesApply_notIn($where, value) {
  return pgConnectionFilterApplyFromOperator("notIn", resolveInequalAll, undefined, resolveArrayInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveLessThan = (i, v) => sql`${i} < ${v}`;
function pgAggregatesApply_lessThan($where, value) {
  return pgConnectionFilterApplyFromOperator("lessThan", resolveLessThan, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveLessThanOrEqualTo = (i, v) => sql`${i} <= ${v}`;
function pgAggregatesApply_lessThanOrEqualTo($where, value) {
  return pgConnectionFilterApplyFromOperator("lessThanOrEqualTo", resolveLessThanOrEqualTo, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveGreaterThan = (i, v) => sql`${i} > ${v}`;
function pgAggregatesApply_greaterThan($where, value) {
  return pgConnectionFilterApplyFromOperator("greaterThan", resolveGreaterThan, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveGreaterThanOrEqualTo = (i, v) => sql`${i} >= ${v}`;
function pgAggregatesApply_greaterThanOrEqualTo($where, value) {
  return pgConnectionFilterApplyFromOperator("greaterThanOrEqualTo", resolveGreaterThanOrEqualTo, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
}
const resolveLike = (i, v) => sql`${i} LIKE ${v}`;
function escapeLikeWildcards(input) {
  if (typeof input !== "string") throw Error("Non-string input was provided to escapeLikeWildcards");else return input.split("%").join("\\%").split("_").join("\\_");
}
const resolveInputContains = input => `%${escapeLikeWildcards(input)}%`;
const resolveNotLike = (i, v) => sql`${i} NOT LIKE ${v}`;
const resolveILike = (i, v) => sql`${i} ILIKE ${v}`;
const forceTextTypesInsensitive = [TYPES.char, TYPES.bpchar];
function resolveInputCodecInsensitive(c) {
  if (c.arrayOfCodec) {
    if (forceTextTypesInsensitive.includes(resolveDomains(c.arrayOfCodec))) return listOfCodec(TYPES.text, {
      extensions: {
        listItemNonNull: c.extensions?.listItemNonNull
      }
    });
    return c;
  } else {
    if (forceTextTypesInsensitive.includes(resolveDomains(c))) return TYPES.text;
    return c;
  }
}
function resolveSqlIdentifierInsensitive(identifier, c) {
  if (c.arrayOfCodec && forceTextTypesInsensitive.includes(resolveDomains(c.arrayOfCodec))) return [sql`(${identifier})::text[]`, listOfCodec(TYPES.text, {
    extensions: {
      listItemNonNull: c.extensions?.listItemNonNull
    }
  })];else if (forceTextTypesInsensitive.includes(resolveDomains(c))) return [sql`(${identifier})::text`, TYPES.text];else return [identifier, c];
}
const resolveNotILike = (i, v) => sql`${i} NOT ILIKE ${v}`;
const resolveInputStartsWith = input => `${escapeLikeWildcards(input)}%`;
const resolveInputEndsWith = input => `%${escapeLikeWildcards(input)}`;
function resolveInputCodecInsensitiveOperator(inputCodec) {
  return resolveDomains(inputCodec) === TYPES.citext ? inputCodec : TYPES.text;
}
function resolveSqlIdentifierInsensitiveOperator(sourceAlias, codec) {
  return resolveDomains(codec) === TYPES.citext ? [sourceAlias, codec] : [sql`lower(${sourceAlias}::text)`, TYPES.text];
}
function resolveSqlValueInsensitiveOperator(_unused, input, inputCodec) {
  const sqlValue = sqlValueWithCodec(input, inputCodec);
  if (inputCodec === TYPES.citext) return sqlValue;else return sql`lower(${sqlValue})`;
}
function resolveInputCodecInsensitiveOperator_list(inputCodec) {
  const t = resolveDomains(inputCodec) === TYPES.citext ? inputCodec : TYPES.text;
  return listOfCodec(t, {
    extensions: {
      listItemNonNull: !0
    }
  });
}
function resolveSqlValueInsensitiveOperator_list(_unused, input, inputCodec) {
  const sqlList = sqlValueWithCodec(input, inputCodec);
  if (inputCodec.arrayOfCodec === TYPES.citext) return sqlList;else return sql`(select lower(t) from unnest(${sqlList}) t)`;
}
const AssigneeOrderBy_USER_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "user_id",
    direction: "ASC"
  });
};
const AssigneeOrderBy_USER_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "user_id",
    direction: "DESC"
  });
};
const AssigneeOrderBy_TASK_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "task_id",
    direction: "ASC"
  });
  queryBuilder.setOrderIsUnique();
};
const AssigneeOrderBy_TASK_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "task_id",
    direction: "DESC"
  });
  queryBuilder.setOrderIsUnique();
};
const AssigneeOrderBy_CREATED_AT_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "created_at",
    direction: "ASC"
  });
};
const AssigneeOrderBy_CREATED_AT_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "created_at",
    direction: "DESC"
  });
};
const AssigneeOrderBy_UPDATED_AT_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "updated_at",
    direction: "ASC"
  });
};
const AssigneeOrderBy_UPDATED_AT_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "updated_at",
    direction: "DESC"
  });
};
const AssigneeOrderBy_DELETED_AT_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "deleted_at",
    direction: "ASC"
  });
};
const AssigneeOrderBy_DELETED_AT_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "deleted_at",
    direction: "DESC"
  });
};
const Emoji_postIdPlan = $record => {
  return $record.get("post_id");
};
const Emoji_postPlan = $record => spec_resource_postPgResource.get({
  id: $record.get("post_id")
});
function EmojiDistinctCountAggregates_rowIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function EmojiDistinctCountAggregates_postIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "post_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function EmojiGroupBy_POST_IDApply($pgSelect) {
  applyGroupByAttribute("post_id", TYPES.uuid, $pgSelect);
}
const EmojiCondition_rowIdApply = ($condition, val) => applyAttributeCondition("id", TYPES.uuid, $condition, val);
const EmojiCondition_postIdApply = ($condition, val) => applyAttributeCondition("post_id", TYPES.uuid, $condition, val);
const EmojiOrderBy_ROW_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "id",
    direction: "ASC"
  });
  queryBuilder.setOrderIsUnique();
};
const EmojiOrderBy_ROW_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "id",
    direction: "DESC"
  });
  queryBuilder.setOrderIsUnique();
};
const EmojiOrderBy_POST_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "post_id",
    direction: "ASC"
  });
};
const EmojiOrderBy_POST_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "post_id",
    direction: "DESC"
  });
};
const Attachment_organizationIdPlan = $record => {
  return $record.get("organization_id");
};
const JSONSerialize = value => value;
function AttachmentDistinctCountAggregates_authorIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "author_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function AttachmentDistinctCountAggregates_organizationIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "organization_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function AttachmentDistinctCountAggregates_urlPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "url", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function AttachmentGroupBy_AUTHOR_IDApply($pgSelect) {
  applyGroupByAttribute("author_id", TYPES.uuid, $pgSelect);
}
function AttachmentGroupBy_ORGANIZATION_IDApply($pgSelect) {
  applyGroupByAttribute("organization_id", TYPES.text, $pgSelect);
}
function AttachmentGroupBy_URLApply($pgSelect) {
  applyGroupByAttribute("url", TYPES.text, $pgSelect);
}
const AttachmentCondition_authorIdApply = ($condition, val) => applyAttributeCondition("author_id", TYPES.uuid, $condition, val);
const AttachmentCondition_organizationIdApply = ($condition, val) => applyAttributeCondition("organization_id", TYPES.text, $condition, val);
const AttachmentCondition_urlApply = ($condition, val) => applyAttributeCondition("url", TYPES.text, $condition, val);
const AttachmentOrderBy_TASK_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "task_id",
    direction: "ASC"
  });
};
const AttachmentOrderBy_TASK_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "task_id",
    direction: "DESC"
  });
};
const AttachmentOrderBy_AUTHOR_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "author_id",
    direction: "ASC"
  });
};
const AttachmentOrderBy_AUTHOR_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "author_id",
    direction: "DESC"
  });
};
const AttachmentOrderBy_ORGANIZATION_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "organization_id",
    direction: "ASC"
  });
};
const AttachmentOrderBy_ORGANIZATION_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "organization_id",
    direction: "DESC"
  });
};
const AttachmentOrderBy_URL_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "url",
    direction: "ASC"
  });
};
const AttachmentOrderBy_URL_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "url",
    direction: "DESC"
  });
};
function PostDistinctCountAggregates_titlePlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "title", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function PostDistinctCountAggregates_descriptionPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "description", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function PostGroupBy_TITLEApply($pgSelect) {
  applyGroupByAttribute("title", TYPES.text, $pgSelect);
}
function PostGroupBy_DESCRIPTIONApply($pgSelect) {
  applyGroupByAttribute("description", TYPES.text, $pgSelect);
}
const PostCondition_titleApply = ($condition, val) => applyAttributeCondition("title", TYPES.text, $condition, val);
const PostCondition_descriptionApply = ($condition, val) => applyAttributeCondition("description", TYPES.text, $condition, val);
const PostOrderBy_TITLE_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "title",
    direction: "ASC"
  });
};
const PostOrderBy_TITLE_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "title",
    direction: "DESC"
  });
};
const PostOrderBy_DESCRIPTION_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "description",
    direction: "ASC"
  });
};
const PostOrderBy_DESCRIPTION_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "description",
    direction: "DESC"
  });
};
function TaskDistinctCountAggregates_columnIndexPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "column_index", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function TaskDistinctCountAggregates_projectIdPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "project_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function TaskGroupBy_COLUMN_INDEXApply($pgSelect) {
  applyGroupByAttribute("column_index", TYPES.text, $pgSelect);
}
function TaskGroupBy_PROJECT_IDApply($pgSelect) {
  applyGroupByAttribute("project_id", TYPES.uuid, $pgSelect);
}
const TaskCondition_columnIndexApply = ($condition, val) => applyAttributeCondition("column_index", TYPES.text, $condition, val);
const TaskCondition_projectIdApply = ($condition, val) => applyAttributeCondition("project_id", TYPES.uuid, $condition, val);
const decodeNodeId_project = makeDecodeNodeIdRuntime([nodeIdHandler_Project]);
const getIdentifiers_project = nodeId => getIdentifiersFromSpecifier1(nodeIdHandler_Project, decodeNodeId_project(nodeId));
const localAttributeCodecs_task_projectByMyProjectId = [TYPES.uuid];
function TaskToManyAssigneeFilter_everyApply($where, value) {
  assertAllowed(value, "object");
  if (value == null) return;
  if (!$where.extensions.pgFilterRelation) throw Error("Invalid use of filter, 'pgFilterRelation' expected");
  const {
      localAttributes,
      remoteAttributes,
      tableExpression,
      alias
    } = $where.extensions.pgFilterRelation,
    $subQuery = $where.notPlan().existsPlan({
      tableExpression,
      alias
    });
  localAttributes.forEach((localAttribute, i) => {
    const remoteAttribute = remoteAttributes[i];
    $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
  });
  $subQuery.ignoreUnlessAmended();
  return $subQuery.notPlan().andPlan();
}
function TaskToManyAssigneeFilter_someApply($where, value) {
  assertAllowed(value, "object");
  if (value == null) return;
  if (!$where.extensions.pgFilterRelation) throw Error("Invalid use of filter, 'pgFilterRelation' expected");
  const {
      localAttributes,
      remoteAttributes,
      tableExpression,
      alias
    } = $where.extensions.pgFilterRelation,
    $subQuery = $where.existsPlan({
      tableExpression,
      alias
    });
  localAttributes.forEach((localAttribute, i) => {
    const remoteAttribute = remoteAttributes[i];
    $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
  });
  $subQuery.ignoreUnlessAmended();
  return $subQuery;
}
function TaskToManyAssigneeFilter_noneApply($where, value) {
  assertAllowed(value, "object");
  if (value == null) return;
  if (!$where.extensions.pgFilterRelation) throw Error("Invalid use of filter, 'pgFilterRelation' expected");
  const {
      localAttributes,
      remoteAttributes,
      tableExpression,
      alias
    } = $where.extensions.pgFilterRelation,
    $subQuery = $where.notPlan().existsPlan({
      tableExpression,
      alias
    });
  localAttributes.forEach((localAttribute, i) => {
    const remoteAttribute = remoteAttributes[i];
    $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
  });
  $subQuery.ignoreUnlessAmended();
  return $subQuery;
}
class PgAggregateConditionExpression extends Modifier {
  spec;
  pgWhereConditionSpecListToSQL;
  alias;
  conditions = [];
  constructor(parent, spec, pgWhereConditionSpecListToSQL) {
    super(parent);
    this.spec = spec;
    this.pgWhereConditionSpecListToSQL = pgWhereConditionSpecListToSQL;
    this.alias = parent.alias;
  }
  where(condition) {
    this.conditions.push(condition);
  }
  apply() {
    const sqlCondition = this.pgWhereConditionSpecListToSQL(this.alias, this.conditions);
    if (sqlCondition) this.parent.expression(sqlCondition);
  }
}
class PgAggregateCondition extends Modifier {
  pgWhereConditionSpecListToSQL;
  sql;
  tableExpression;
  alias;
  conditions = [];
  expressions = [];
  constructor(parent, options, pgWhereConditionSpecListToSQL) {
    super(parent);
    this.pgWhereConditionSpecListToSQL = pgWhereConditionSpecListToSQL;
    const {
      sql,
      tableExpression,
      alias
    } = options;
    this.sql = sql;
    this.alias = sql.identifier(Symbol(alias ?? "aggregate"));
    this.tableExpression = tableExpression;
  }
  where(condition) {
    this.conditions.push(condition);
  }
  expression(expression) {
    this.expressions.push(expression);
  }
  forAggregate(spec) {
    return new PgAggregateConditionExpression(this, spec, this.pgWhereConditionSpecListToSQL);
  }
  apply() {
    const {
        sql
      } = this,
      sqlCondition = this.pgWhereConditionSpecListToSQL(this.alias, this.conditions),
      where = sqlCondition ? sql`where ${sqlCondition}` : sql.blank,
      boolExpr = this.expressions.length === 0 ? sql.true : sql.parens(sql.join(this.expressions.map(expr => sql.parens(expr)), `
and
`)),
      subquery = sql`(${sql.indent`\
select ${boolExpr}
from ${this.tableExpression} as ${this.alias}
${where}`}
group by ())`;
    return this.parent.where(subquery);
  }
}
const pgAggregatesApply = ($where, input) => {
  if (input == null) return;
  if (!$where.extensions.pgFilterRelation) throw Error("Invalid use of filter, 'pgFilterRelation' expected");
  const {
      localAttributes,
      remoteAttributes,
      tableExpression,
      alias
    } = $where.extensions.pgFilterRelation,
    $subQuery = new PgAggregateCondition($where, {
      sql,
      tableExpression,
      alias
    }, pgWhereConditionSpecListToSQL);
  localAttributes.forEach((localAttribute, i) => {
    const remoteAttribute = remoteAttributes[i];
    $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
  });
  return $subQuery;
};
function TaskToManyAssigneeFilter_aggregatesApply($where, input) {
  return pgAggregatesApply($where, input);
}
function pgAggregateApplyForeignCondition($subquery, input) {
  if (input == null) return;
  return new PgCondition($subquery, !1, "AND");
}
const filterApply = ($subquery, input) => pgAggregateApplyForeignCondition($subquery, input);
function AssigneeAggregatesFilter_distinctCountApply($subquery, input) {
  if (input == null) return;
  return $subquery.forAggregate(pgAggregateSpec_distinctCount);
}
const pgAggregateApplyAttributeOrder = (attributeName, attrCodec, rawAttrCodec, $parent, input) => {
  if (input == null) return;
  const $col = new PgCondition($parent);
  $col.extensions.pgFilterAttribute = {
    codec: attrCodec,
    expression: pgAggregateSpec_distinctCount.sqlAggregateWrap(sql`${$col.alias}.${sql.identifier(attributeName)}`, rawAttrCodec)
  };
  return $col;
};
function AssigneeDistinctCountAggregateFilter_taskIdApply($parent, input) {
  return pgAggregateApplyAttributeOrder("task_id", TYPES.bigint, TYPES.uuid, $parent, input);
}
function AssigneeDistinctCountAggregateFilter_createdAtApply($parent, input) {
  return pgAggregateApplyAttributeOrder("created_at", TYPES.bigint, TYPES.timestamptz, $parent, input);
}
function AssigneeDistinctCountAggregateFilter_updatedAtApply($parent, input) {
  return pgAggregateApplyAttributeOrder("updated_at", TYPES.bigint, TYPES.timestamptz, $parent, input);
}
const TaskOrderBy_COLUMN_INDEX_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "column_index",
    direction: "ASC"
  });
};
const TaskOrderBy_COLUMN_INDEX_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "column_index",
    direction: "DESC"
  });
};
const TaskOrderBy_PROJECT_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "project_id",
    direction: "ASC"
  });
  queryBuilder.setOrderIsUnique();
};
const TaskOrderBy_PROJECT_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "project_id",
    direction: "DESC"
  });
  queryBuilder.setOrderIsUnique();
};
const UserPreference_viewModePlan = $record => {
  return $record.get("view_mode");
};
function ProjectDistinctCountAggregates_namePlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "name", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function ProjectGroupBy_NAMEApply($pgSelect) {
  applyGroupByAttribute("name", TYPES.text, $pgSelect);
}
const ProjectCondition_nameApply = ($condition, val) => applyAttributeCondition("name", TYPES.text, $condition, val);
const ProjectOrderBy_NAME_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "name",
    direction: "ASC"
  });
};
const ProjectOrderBy_NAME_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "name",
    direction: "DESC"
  });
};
const ProjectOrderBy_COLOR_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "color",
    direction: "ASC"
  });
};
const ProjectOrderBy_COLOR_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "color",
    direction: "DESC"
  });
};
function ColumnDistinctCountAggregates_indexPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "index", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function ColumnDistinctCountAggregates_iconPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "icon", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function ColumnGroupBy_INDEXApply($pgSelect) {
  applyGroupByAttribute("index", TYPES.text, $pgSelect);
}
function ColumnGroupBy_ICONApply($pgSelect) {
  applyGroupByAttribute("icon", TYPES.text, $pgSelect);
}
const ColumnCondition_indexApply = ($condition, val) => applyAttributeCondition("index", TYPES.text, $condition, val);
const ColumnCondition_iconApply = ($condition, val) => applyAttributeCondition("icon", TYPES.text, $condition, val);
const ColumnOrderBy_PROJECT_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "project_id",
    direction: "ASC"
  });
};
const ColumnOrderBy_PROJECT_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "project_id",
    direction: "DESC"
  });
};
const ColumnOrderBy_INDEX_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "index",
    direction: "ASC"
  });
};
const ColumnOrderBy_INDEX_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "index",
    direction: "DESC"
  });
};
const ColumnOrderBy_ICON_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "icon",
    direction: "ASC"
  });
};
const ColumnOrderBy_ICON_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "icon",
    direction: "DESC"
  });
};
function LabelDistinctCountAggregates_colorPlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.text, "color", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function LabelGroupBy_COLORApply($pgSelect) {
  applyGroupByAttribute("color", TYPES.text, $pgSelect);
}
const LabelCondition_colorApply = ($condition, val) => applyAttributeCondition("color", TYPES.text, $condition, val);
const UserPreferenceCondition_viewModeApply = ($condition, val) => applyAttributeCondition("view_mode", TYPES.varchar, $condition, val);
const resolveContains = (i, v) => sql`${i} @> ${v}`;
const resolveContainedBy = (i, v) => sql`${i} <@ ${v}`;
const resolveOverlaps = (i, v) => sql`${i} && ${v}`;
const resolveAnyEqualTo = (i, v) => sql`${v} = ANY (${i})`;
function resolveArrayItemInputCodecSensitive(c) {
  if (c.arrayOfCodec) {
    if (forceTextTypesSensitive.includes(resolveDomains(c.arrayOfCodec))) return TYPES.text;
    return c.arrayOfCodec;
  } else throw Error("Expected array codec");
}
const resolveAnyNotEqualTo = (i, v) => sql`${v} <> ANY (${i})`;
const resolveAnyLessThan = (i, v) => sql`${v} > ANY (${i})`;
const resolveAnyLessThanOrEqualTo = (i, v) => sql`${v} >= ANY (${i})`;
const resolveAnyGreaterThan = (i, v) => sql`${v} < ANY (${i})`;
const resolveAnyGreaterThanOrEqualTo = (i, v) => sql`${v} <= ANY (${i})`;
const UserPreferenceOrderBy_USER_ID_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "user_id",
    direction: "ASC"
  });
  queryBuilder.setOrderIsUnique();
};
const UserPreferenceOrderBy_USER_ID_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "user_id",
    direction: "DESC"
  });
  queryBuilder.setOrderIsUnique();
};
const UserPreferenceOrderBy_VIEW_MODE_ASCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "view_mode",
    direction: "ASC"
  });
};
const UserPreferenceOrderBy_VIEW_MODE_DESCApply = queryBuilder => {
  queryBuilder.orderBy({
    attribute: "view_mode",
    direction: "DESC"
  });
};
function UserPreferenceDistinctCountAggregates_viewModePlan($pgSelectSingle) {
  return pgAggregatesPlanAggregateAttribute(TYPES.varchar, "view_mode", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
}
function UserPreferenceGroupBy_VIEW_MODEApply($pgSelect) {
  applyGroupByAttribute("view_mode", TYPES.varchar, $pgSelect);
}
function getClientMutationIdForCreatePlan($mutation) {
  return $mutation.getStepForKey("result").getMeta("clientMutationId");
}
function planCreatePayloadResult($object) {
  return $object.get("result");
}
const EMPTY_OBJECT2 = Object.freeze({});
function queryPlan() {
  return constant(EMPTY_OBJECT2);
}
const getPgSelectSingleFromMutationResult = (resource, pkAttributes, $mutation) => {
  const $result = $mutation.getStepForKey("result", !0);
  if (!$result) return null;
  if ($result instanceof PgDeleteSingleStep) return pgSelectFromRecord($result.resource, $result.record());else {
    const spec = pkAttributes.reduce((memo, attributeName) => {
      memo[attributeName] = $result.get(attributeName);
      return memo;
    }, Object.create(null));
    return resource.find(spec);
  }
};
const pgMutationPayloadEdge = (resource, pkAttributes, $mutation, fieldArgs) => {
  const $select = getPgSelectSingleFromMutationResult(resource, pkAttributes, $mutation);
  if (!$select) return constant(null);
  fieldArgs.apply($select, "orderBy");
  const $connection = connection($select);
  return new EdgeStep($connection, first($connection));
};
const CreateAssigneePayload_assigneeEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_assigneePgResource, assigneeUniques[0].attributes, $mutation, fieldArgs);
function applyClientMutationIdForCreate(qb, val) {
  qb.setMeta("clientMutationId", val);
}
function applyCreateFields(qb, arg) {
  if (arg != null) return qb.setBuilder();
}
function AssigneeInput_userIdApply(obj, val, info) {
  obj.set("user_id", bakedInputRuntime(info.schema, info.field.type, val));
}
function AssigneeInput_taskIdApply(obj, val, info) {
  obj.set("task_id", bakedInputRuntime(info.schema, info.field.type, val));
}
function AssigneeInput_createdAtApply(obj, val, info) {
  obj.set("created_at", bakedInputRuntime(info.schema, info.field.type, val));
}
function AssigneeInput_updatedAtApply(obj, val, info) {
  obj.set("updated_at", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateColumnPayload_columnEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_columnPgResource, columnUniques[0].attributes, $mutation, fieldArgs);
function ColumnInput_rowIdApply(obj, val, info) {
  obj.set("id", bakedInputRuntime(info.schema, info.field.type, val));
}
function ColumnInput_titleApply(obj, val, info) {
  obj.set("title", bakedInputRuntime(info.schema, info.field.type, val));
}
function ColumnInput_projectIdApply(obj, val, info) {
  obj.set("project_id", bakedInputRuntime(info.schema, info.field.type, val));
}
function ColumnInput_indexApply(obj, val, info) {
  obj.set("index", bakedInputRuntime(info.schema, info.field.type, val));
}
function ColumnInput_iconApply(obj, val, info) {
  obj.set("icon", bakedInputRuntime(info.schema, info.field.type, val));
}
function ColumnInput_isDoneApply(obj, val, info) {
  obj.set("is_done", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateEmojiPayload_emojiEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_emojiPgResource, emojiUniques[0].attributes, $mutation, fieldArgs);
function EmojiInput_emojiApply(obj, val, info) {
  obj.set("emoji", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateLabelPayload_labelEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_labelPgResource, labelUniques[0].attributes, $mutation, fieldArgs);
function LabelInput_nameApply(obj, val, info) {
  obj.set("name", bakedInputRuntime(info.schema, info.field.type, val));
}
function LabelInput_colorApply(obj, val, info) {
  obj.set("color", bakedInputRuntime(info.schema, info.field.type, val));
}
function LabelInput_organizationIdApply(obj, val, info) {
  obj.set("organization_id", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateNotificationPreferencePayload_notificationPreferenceEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_notification_preferencePgResource, notification_preferenceUniques[0].attributes, $mutation, fieldArgs);
function NotificationPreferenceInput_emailTaskAssignedApply(obj, val, info) {
  obj.set("email_task_assigned", bakedInputRuntime(info.schema, info.field.type, val));
}
function NotificationPreferenceInput_taskAssignedCadenceApply(obj, val, info) {
  obj.set("task_assigned_cadence", bakedInputRuntime(info.schema, info.field.type, val));
}
function NotificationPreferenceInput_emailTaskCommentApply(obj, val, info) {
  obj.set("email_task_comment", bakedInputRuntime(info.schema, info.field.type, val));
}
function NotificationPreferenceInput_emailTaskMentionApply(obj, val, info) {
  obj.set("email_task_mention", bakedInputRuntime(info.schema, info.field.type, val));
}
function NotificationPreferenceInput_emailTaskMovedApply(obj, val, info) {
  obj.set("email_task_moved", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreatePostPayload_postEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_postPgResource, postUniques[0].attributes, $mutation, fieldArgs);
function PostInput_descriptionApply(obj, val, info) {
  obj.set("description", bakedInputRuntime(info.schema, info.field.type, val));
}
function PostInput_authorIdApply(obj, val, info) {
  obj.set("author_id", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateProjectPayload_projectEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_projectPgResource, projectUniques[0].attributes, $mutation, fieldArgs);
function ProjectInput_prefixApply(obj, val, info) {
  obj.set("prefix", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_projectColumnIdApply(obj, val, info) {
  obj.set("project_column_id", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_slugApply(obj, val, info) {
  obj.set("slug", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_columnIndexApply(obj, val, info) {
  obj.set("column_index", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_isPublicApply(obj, val, info) {
  obj.set("is_public", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_nextTaskNumberApply(obj, val, info) {
  obj.set("next_task_number", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_imageApply(obj, val, info) {
  obj.set("image", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_backgroundApply(obj, val, info) {
  obj.set("background", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectInput_imageLqipApply(obj, val, info) {
  obj.set("image_lqip", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateProjectColumnPayload_projectColumnEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_project_columnPgResource, project_columnUniques[0].attributes, $mutation, fieldArgs);
const CreateProjectLinkPayload_projectLinkEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_project_linkPgResource, project_linkUniques[0].attributes, $mutation, fieldArgs);
function ProjectLinkInput_urlApply(obj, val, info) {
  obj.set("url", bakedInputRuntime(info.schema, info.field.type, val));
}
function ProjectLinkInput_orderApply(obj, val, info) {
  obj.set("order", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateTaskPayload_taskEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_taskPgResource, taskUniques[0].attributes, $mutation, fieldArgs);
function TaskInput_contentApply(obj, val, info) {
  obj.set("content", bakedInputRuntime(info.schema, info.field.type, val));
}
function TaskInput_priorityApply(obj, val, info) {
  obj.set("priority", bakedInputRuntime(info.schema, info.field.type, val));
}
function TaskInput_columnIdApply(obj, val, info) {
  obj.set("column_id", bakedInputRuntime(info.schema, info.field.type, val));
}
function TaskInput_dueDateApply(obj, val, info) {
  obj.set("due_date", bakedInputRuntime(info.schema, info.field.type, val));
}
function TaskInput_dueHasTimeApply(obj, val, info) {
  obj.set("due_has_time", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateTaskLabelPayload_taskLabelEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_task_labelPgResource, task_labelUniques[0].attributes, $mutation, fieldArgs);
const CreateUserPayload_userEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_userPgResource, userUniques[0].attributes, $mutation, fieldArgs);
function UserInput_avatarUrlApply(obj, val, info) {
  obj.set("avatar_url", bakedInputRuntime(info.schema, info.field.type, val));
}
const CreateUserPreferencePayload_userPreferenceEdgePlan = ($mutation, fieldArgs) => pgMutationPayloadEdge(spec_resource_user_preferencePgResource, user_preferenceUniques[0].attributes, $mutation, fieldArgs);
function UserPreferenceInput_hiddenColumnIdsApply(obj, val, info) {
  obj.set("hidden_column_ids", bakedInputRuntime(info.schema, info.field.type, val));
}
function UserPreferenceInput_viewModeApply(obj, val, info) {
  obj.set("view_mode", bakedInputRuntime(info.schema, info.field.type, val));
}
function UserPreferenceInput_pinOrderApply(obj, val, info) {
  obj.set("pin_order", bakedInputRuntime(info.schema, info.field.type, val));
}
const MoveTaskPayload_taskId_plan = $row => lambda($row, r => r?.["id"] ?? null);
const MoveTaskPayload_projectId_plan = $row => lambda($row, r => r?.["projectId"] ?? null);
const Viewer_rowId_plan = $value => lambda($value, value => value?.["id"] ?? null);
const Viewer_name_plan = $value => lambda($value, value => value?.["name"] ?? null);
const WebhookEndpointInfo_url_plan = $row => lambda($row, r => r?.["url"] ?? null);
const WebhookEndpointInfo_enabled_plan = $row => lambda($row, r => r?.["enabled"] ?? null);
const WebhookEndpointInfo_createdAt_plan = $row => lambda($row, r => r?.["createdAt"] ?? null);
const CreateWebhookEndpointPayload_secret_plan = $row => lambda($row, r => r?.["secret"] ?? null);
const CreateApiTokenPayload_name_plan = $row => lambda($row, r => r?.["name"] ?? null);
const RevokeApiTokenPayload_revoked_plan = $row => lambda($row, r => r?.["revoked"] ?? null);
const ApiTokenInfo_lastUsedAt_plan = $row => lambda($row, r => r?.["lastUsedAt"] ?? null);
const EMPTY_OBJECT3 = Object.freeze({});
const Query_assigneePlan = (_$root, {
  $taskId,
  $userId
}) => spec_resource_assigneePgResource.get({
  task_id: $taskId,
  user_id: $userId
});
const Query_taskLabelPlan = (_$root, {
  $taskId,
  $labelId
}) => spec_resource_task_labelPgResource.get({
  task_id: $taskId,
  label_id: $labelId
});
const oldPlan = (_$root, {
  $email
}) => spec_resource_userPgResource.get({
  email: $email
});
const planWrapper = () => constant(null);
const specForHandlerCache = new Map();
function specForHandler(handler) {
  const existing = specForHandlerCache.get(handler);
  if (existing) return existing;
  const spec = markSyncAndSafe(function spec(nodeId) {
    if (nodeId == null) return null;
    try {
      const specifier = handler.codec.decode(nodeId);
      if (handler.match(specifier)) return specifier;
    } catch {}
    return null;
  }, `specifier_${handler.typeName}_${handler.codec.name}`);
  specForHandlerCache.set(handler, spec);
  return spec;
}
const nodeFetcher_Assignee = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Assignee));
  return nodeIdHandler_Assignee.get(nodeIdHandler_Assignee.getSpec($decoded));
};
const nodeFetcher_Attachment = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Attachment));
  return nodeIdHandler_Attachment.get(nodeIdHandler_Attachment.getSpec($decoded));
};
const nodeFetcher_Column = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Column));
  return nodeIdHandler_Column.get(nodeIdHandler_Column.getSpec($decoded));
};
const nodeFetcher_Emoji = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Emoji));
  return nodeIdHandler_Emoji.get(nodeIdHandler_Emoji.getSpec($decoded));
};
const nodeFetcher_Label = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Label));
  return nodeIdHandler_Label.get(nodeIdHandler_Label.getSpec($decoded));
};
const nodeFetcher_LinkUnfurl = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_LinkUnfurl));
  return nodeIdHandler_LinkUnfurl.get(nodeIdHandler_LinkUnfurl.getSpec($decoded));
};
const nodeFetcher_NotificationPreference = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_NotificationPreference));
  return nodeIdHandler_NotificationPreference.get(nodeIdHandler_NotificationPreference.getSpec($decoded));
};
const nodeFetcher_Post = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Post));
  return nodeIdHandler_Post.get(nodeIdHandler_Post.getSpec($decoded));
};
const nodeFetcher_Project = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Project));
  return nodeIdHandler_Project.get(nodeIdHandler_Project.getSpec($decoded));
};
const nodeFetcher_ProjectColumn = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_ProjectColumn));
  return nodeIdHandler_ProjectColumn.get(nodeIdHandler_ProjectColumn.getSpec($decoded));
};
const nodeFetcher_ProjectLabel = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_ProjectLabel));
  return nodeIdHandler_ProjectLabel.get(nodeIdHandler_ProjectLabel.getSpec($decoded));
};
const nodeFetcher_ProjectLink = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_ProjectLink));
  return nodeIdHandler_ProjectLink.get(nodeIdHandler_ProjectLink.getSpec($decoded));
};
const nodeFetcher_ProjectProjectLabel = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_ProjectProjectLabel));
  return nodeIdHandler_ProjectProjectLabel.get(nodeIdHandler_ProjectProjectLabel.getSpec($decoded));
};
const nodeFetcher_Setting = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Setting));
  return nodeIdHandler_Setting.get(nodeIdHandler_Setting.getSpec($decoded));
};
const nodeFetcher_Task = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_Task));
  return nodeIdHandler_Task.get(nodeIdHandler_Task.getSpec($decoded));
};
const nodeFetcher_TaskLabel = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_TaskLabel));
  return nodeIdHandler_TaskLabel.get(nodeIdHandler_TaskLabel.getSpec($decoded));
};
const nodeFetcher_User = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_User));
  return nodeIdHandler_User.get(nodeIdHandler_User.getSpec($decoded));
};
const nodeFetcher_UserPreference = $nodeId => {
  const $decoded = lambda($nodeId, specForHandler(nodeIdHandler_UserPreference));
  return nodeIdHandler_UserPreference.get(nodeIdHandler_UserPreference.getSpec($decoded));
};
const allFields = [{
  name: "rowId",
  type: "UUID!"
}, {
  name: "identityProviderId",
  type: "UUID!"
}, {
  name: "name",
  type: "String!"
}, {
  name: "email",
  type: "String!"
}];
function oldPlan5(_, args) {
  const $insert = pgInsertSingle(spec_resource_assigneePgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper2 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "assignee"]),
    $db = context().get("db");
  sideEffect([$input, $db], async ([input, db]) => {
    const assigneeInput = input,
      idpUserId = assigneeInput.userId,
      user = await db.query.users.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.identityProviderId, idpUserId);
        },
        columns: {
          id: !0
        }
      });
    if (user) {
      assigneeInput.userId = user.id;
      return;
    }
    const provisioned = await upsertActiveUser(db, idpUserId, async tx => {
      await tx.insert(users).values({
        identityProviderId: idpUserId,
        name: "Pending member",
        email: `${idpUserId}@users.runa.local`
      }).onConflictDoNothing();
      const row = await tx.query.users.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.identityProviderId, idpUserId);
        },
        columns: {
          id: !0
        }
      });
      if (!row) throw Error("Cannot assign this user - failed to provision a local record. Please try again.");
      return row;
    });
    if (!provisioned) throw Error("User not found");
    assigneeInput.userId = provisioned.id;
  });
  return plan();
};
function oldPlan4(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan5.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createAssignee, but that function did not return a step!
${String(oldPlan5)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper2(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper3 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "assignee"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    const {
        taskId,
        userId
      } = input,
      task = await db.query.tasks.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, taskId);
        },
        with: {
          assignees: !0,
          project: !0
        }
      });
    if (!task) throw Error("Task not found");
    if (!(await checkPermission(observer.identityProviderId, "project", task.project.id, "member", accessToken, authzCache))) throw Error("Unauthorized");
    const localUser = await db.query.users.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, userId);
      },
      columns: {
        identityProviderId: !0
      }
    });
    if (!(await checkPermission(localUser?.identityProviderId ?? userId, "organization", task.project.organizationId, "member", accessToken, authzCache))) throw Error("User not found");
    if (!(await isWithinLimit({
      organizationId: task.project.organizationId
    }, FEATURE_KEYS.MAX_ASSIGNEES, task.assignees.length, billingBypassOrgIds))) throw Error("Maximum number of assignees reached");
  });
  return plan();
};
function oldPlan3(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan4.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createAssignee, but that function did not return a step!
${String(oldPlan4)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper3(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const eventMeta = (observer, resourceType, resourceName) => ({
  resourceType,
  ...(resourceName != null ? {
    resourceName
  } : {}),
  ...(observer ? {
    actorId: observer.id,
    actorIdpId: observer.identityProviderId,
    actorName: observer.name,
    actorEmail: observer.email
  } : {})
});
const buildResourceEvent = (spec, id, row, observer, changes) => {
  const rawName = spec.nameColumn ? row?.[spec.nameColumn] : null,
    resourceName = rawName != null ? String(rawName) : null,
    organizationId = spec.orgVia === "direct" ? row?.organizationId : spec.orgVia === "project" ? row?.project?.organizationId : row?.task?.project?.organizationId;
  return {
    type: `runa.${spec.entity}.${spec.action}`,
    data: {
      id,
      ...(organizationId ? {
        organizationId
      } : {}),
      ...(changes && changes.length ? {
        changes
      } : {}),
      ...eventMeta(observer, spec.entity, resourceName)
    },
    ...(organizationId ? {
      organizationId
    } : {}),
    subject: id
  };
};
const resourceEventWith = orgVia => orgVia === "project" ? {
  project: {
    columns: {
      organizationId: !0
    }
  }
} : orgVia === "task" ? {
  task: {
    with: {
      project: {
        columns: {
          organizationId: !0
        }
      }
    }
  }
} : void 0;
const buildAssocChange = (entity, action, name, personId) => {
  if (!name) return [];
  if (entity === "assignee") return [{
    field: "assignees",
    label: action === "created" ? `assigned ${name}` : `unassigned ${name}`,
    ...(personId ? {
      id: personId
    } : {})
  }];
  return [{
    field: "labels",
    label: action === "created" ? `added the ${name} label` : `removed the ${name} label`
  }];
};
const taskIdPath = ["input", "assignee", "taskId"];
const assocIdPath = ["input", "assignee", "userId"];
const planWrapper4 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $taskId = fieldArgs.getRaw(taskIdPath),
    $assocId = fieldArgs.getRaw(assocIdPath),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $taskId, $assocId, $observer, $db], async ([, taskId, assocId, observer, db]) => {
    if (!taskId) return;
    try {
      const row = await db.query.tasks.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, taskId);
          },
          with: resourceEventWith("project")
        }),
        assocRepo = db.query["users"],
        assocColumns = {
          name: !0,
          identityProviderId: !0
        };
      let assoc = assocId && assocRepo ? await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, assocId);
        },
        columns: assocColumns
      }) : null;
      if (!assoc && assocId && assocRepo) assoc = await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.identityProviderId, assocId);
        },
        columns: assocColumns
      });
      const name = assoc?.name ?? null,
        personId = assoc?.identityProviderId ?? null;
      await events.emit(buildResourceEvent({
        entity: "assignee",
        action: "created",
        nameColumn: null,
        orgVia: "project"
      }, taskId, row, observer, buildAssocChange("assignee", "created", name, personId)));
    } catch (error) {
      console.error(`[Events] Failed to emit assignee.created:`, error);
    }
  });
  return $result;
};
function oldPlan2(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan3.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createAssignee, but that function did not return a step!
${String(oldPlan3)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper4(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper5 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $input = fieldArgs.getRaw(["input", "assignee"]),
    $observer = context().get("observer"),
    $organizations = context().get("organizations"),
    $db = context().get("db");
  sideEffect([$result, $input, $observer, $organizations, $db], async ([result, input, observer, organizations, db]) => {
    if (!result) return;
    const {
      taskId,
      userId
    } = input ?? {};
    if (!taskId || !userId) return;
    try {
      const task = await db.query.tasks.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, taskId);
        },
        with: {
          project: !0
        }
      });
      if (!task?.project) return;
      const workspaceSlug = organizations?.find(org => org.id === task.project.organizationId)?.slug;
      try {
        const assignee = await db.query.users.findFirst({
            where(table, {
              eq
            }) {
              return eq(table.id, userId);
            },
            columns: {
              id: !0,
              email: !0,
              name: !0
            }
          }),
          preference = await db.query.notificationPreferences.findFirst({
            where(table, {
              eq
            }) {
              return eq(table.userId, userId);
            },
            columns: {
              emailTaskAssigned: !0,
              taskAssignedCadence: !0
            }
          }),
          resolveInput = {
            assignee: assignee ?? null,
            assigner: observer ? {
              id: observer.id,
              name: observer.name
            } : null,
            task: {
              content: task.content,
              number: task.number
            },
            project: {
              name: task.project.name,
              slug: task.project.slug,
              prefix: task.project.prefix,
              organizationId: task.project.organizationId
            },
            preference: preference ?? null,
            workspaceSlug,
            appBaseUrl: process.env.APP_BASE_URL
          };
        if (preference?.taskAssignedCadence === "digest") {
          const item = resolveAssignmentDigestItem(resolveInput);
          if (item) await enqueueAssignmentDigest(userId, item, task.project.organizationId);
        } else {
          const email = resolveAssignmentEmail(resolveInput);
          if (email) await notifications.sendEmail(email);
        }
      } catch (error) {
        console.error("[Notifications] Failed to send assignment email:", error);
      }
      try {
        await events.emit(buildResourceEvent({
          entity: "assignee",
          action: "created",
          nameColumn: null,
          orgVia: "task"
        }, `${taskId}:${userId}`, {
          task
        }, observer));
      } catch (error) {
        console.error("[Events] Failed to emit assignee.created:", error);
      }
    } catch (error) {
      console.error("[Notifications] Failed to load assignment context:", error);
    }
  });
  return $result;
};
function applyInputToInsert(_, $object) {
  return $object;
}
function oldPlan8(_, args) {
  const $insert = pgInsertSingle(spec_resource_columnPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper6 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "column"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectId = input.projectId;
      if (!(await checkPermission(observer.identityProviderId, "project", projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      const project = await db.query.projects.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, projectId);
        },
        with: {
          columns: !0
        }
      });
      if (!project) throw Error("Project not found");
      if (!(await isWithinLimit({
        organizationId: project.organizationId
      }, FEATURE_KEYS.MAX_COLUMNS, project.columns.length, billingBypassOrgIds))) throw Error("Maximum number of columns reached");
    }
  });
  return plan();
};
function oldPlan7(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan8.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createColumn, but that function did not return a step!
${String(oldPlan8)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper6(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const shouldBlock = result => result.matchedTerms.length > 0 || result.score >= 0.9;
const fields = ["title"];
const planWrapper7 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "column"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan6(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan7.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createColumn, but that function did not return a step!
${String(oldPlan7)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper7(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper8 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = $result.get("result").get("id"),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["columns"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("project")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "column",
          action: "created",
          nameColumn: "title",
          orgVia: "project"
        }, id, row, observer)),
        row = await lookup();
      if (row) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit column.created:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit column.created:`, error);
    }
  });
  return $result;
};
function oldPlan9(_, args) {
  const $insert = pgInsertSingle(spec_resource_emojiPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper9 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "emoji"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const {
        postId,
        userId
      } = input;
      if (userId !== observer.id) throw Error("Unauthorized");
      const post = await db.query.posts.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, postId);
        },
        with: {
          task: {
            columns: {
              projectId: !0
            }
          }
        }
      });
      if (!post) throw Error("Post not found");
      if (!(await checkPermission(observer.identityProviderId, "project", post.task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
function oldPlan11(_, args) {
  const $insert = pgInsertSingle(spec_resource_labelPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper10 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "label"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const {
        projectId,
        organizationId
      } = input;
      if (projectId) {
        if (!(await checkPermission(observer.identityProviderId, "project", projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
        const project = await db.query.projects.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, projectId);
          },
          with: {
            labels: !0
          }
        });
        if (!project) throw Error("Project not found");
        if (!(await isWithinLimit({
          organizationId: project.organizationId
        }, FEATURE_KEYS.MAX_LABELS, project.labels.length, billingBypassOrgIds))) throw Error("Maximum number of labels reached");
      } else if (organizationId) {
        if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
        const orgLabels = await db.query.labels.findMany({
          where(table, {
            eq
          }) {
            return eq(table.organizationId, organizationId);
          },
          columns: {
            id: !0
          }
        });
        if (!(await isWithinLimit({
          organizationId
        }, FEATURE_KEYS.MAX_LABELS, orgLabels.length, billingBypassOrgIds))) throw Error("Maximum number of labels reached");
      } else throw Error("Label must have either projectId or organizationId");
    }
  });
  return plan();
};
function oldPlan10(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan11.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createLabel, but that function did not return a step!
${String(oldPlan11)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper10(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper11 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = $result.get("result").get("id"),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["labels"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("direct")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "label",
          action: "created",
          nameColumn: "name",
          orgVia: "direct"
        }, id, row, observer)),
        row = await lookup();
      if (row) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit label.created:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit label.created:`, error);
    }
  });
  return $result;
};
function oldPlan12(_, args) {
  const $insert = pgInsertSingle(spec_resource_notification_preferencePgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper12 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "notificationPreference"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$input, $observer, $db], async ([input, observer, db]) => {
    if (!observer) throw Error("Unauthorized");
    if (input.userId !== observer.id) throw Error("Unauthorized");
  });
  return plan();
};
function oldPlan17(_, args) {
  const $insert = pgInsertSingle(spec_resource_postPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper13 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "post"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const {
        taskId,
        authorId
      } = input;
      if (authorId !== void 0 && authorId !== observer.id) throw Error("Unauthorized");
      const task = await db.query.tasks.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, taskId);
        },
        columns: {
          projectId: !0
        }
      });
      if (!task) throw Error("Task not found");
      if (!(await checkPermission(observer.identityProviderId, "project", task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  const $author = lambda([$input, $observer], ([input, observer]) => input?.authorId === void 0 ? observer?.id ?? null : void 0),
    $result = plan();
  $result.getStepForKey("result").set("author_id", $author);
  return $result;
};
function oldPlan16(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan17.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createPost, but that function did not return a step!
${String(oldPlan17)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper13(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields2 = ["title", "description"];
const planWrapper14 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "post"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields2) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan15(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan16.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createPost, but that function did not return a step!
${String(oldPlan16)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper14(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper15 = (plan, _, fieldArgs) => {
  const $deletedPost = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = $result.get("result").get("id"),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedPost, $observer, $db], async ([result, rowId, deletedPost, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const lookup = () => db.query.posts.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("task")
        }),
        send = async post => {
          const taskId = post?.taskId;
          if (!taskId) return;
          await events.emit(buildResourceEvent({
            entity: "post",
            action: "created",
            nameColumn: null,
            orgVia: "task"
          }, taskId, post, observer));
        },
        post = await lookup();
      if (post) {
        await send(post);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit post.created:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit post.created:`, error);
    }
  });
  return $result;
};
function oldPlan14(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan15.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createPost, but that function did not return a step!
${String(oldPlan15)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper15(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper16 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $input = fieldArgs.getRaw(["input", "post"]),
    $observer = context().get("observer"),
    $organizations = context().get("organizations"),
    $db = context().get("db");
  sideEffect([$result, $input, $observer, $organizations, $db], ([result, input, observer, organizations, db]) => {
    if (!result) return;
    const {
      taskId,
      description
    } = input ?? {};
    if (!taskId) return;
    notifyCommentCreated({
      db,
      actor: observer ? {
        id: observer.id,
        name: observer.name
      } : null,
      organizations,
      taskId,
      commentHtml: description ?? ""
    });
  });
  return $result;
};
function oldPlan13(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan14.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createPost, but that function did not return a step!
${String(oldPlan14)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper16(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper17 = (plan, $record) => {
  if (!false) return plan();
  const $db = context().get("db");
  sideEffect([$record, $db], async ([record, db]) => {
    if (!record?.id) return;
    const post = await db.query.posts.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, record.id);
      },
      with: {
        task: {
          with: {
            project: !0
          }
        }
      }
    });
    if (post?.task?.project) await indexComment(post, post.task.project.organizationId);
  });
  return plan();
};
function oldPlan24(_, args) {
  const $insert = pgInsertSingle(spec_resource_projectPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper18 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "project"]),
    $patch = constant(null),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $withPgClient = context().get("withPgClient"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $patch, $observer, $db, $withPgClient, $authzCache, $accessToken], async ([input, patch, observer, db, withPgClient, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const {
        organizationId,
        projectColumnId
      } = input;
      if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      if ((await db.query.projectColumns.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, projectColumnId);
        },
        columns: {
          organizationId: !0
        }
      }))?.organizationId !== organizationId) throw Error("Project column not found");
      const settings = await db.query.settings.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.organizationId, organizationId);
          }
        }),
        totalProjects = await withPgClient(null, async client => {
          return (await client.query({
            text: "SELECT count(*)::int as total FROM project WHERE organization_id = $1",
            values: [organizationId]
          })).rows[0]?.total ?? 0;
        });
      if (!(await isWithinLimit(settings ?? {
        organizationId
      }, FEATURE_KEYS.MAX_PROJECTS, totalProjects, billingBypassOrgIds))) throw Error("Maximum number of projects reached");
    }
  });
  return plan();
};
function oldPlan23(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan24.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan24)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper18(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields3 = ["description"];
const planWrapper19 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "project"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields3) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan22(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan23.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan23)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper19(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper20 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $input = fieldArgs.getRaw(["input", "project"]),
    $accessToken = context().get("accessToken"),
    $projectId = $result.getStepForKey("result").get("id");
  sideEffect([$projectId, $input, $accessToken], async ([projectId, input, accessToken]) => {
    if (!projectId) return;
    if (!isAuthzEnabled()) return;
    const {
        organizationId
      } = input,
      result = await writeTuples([{
        user: `organization:${organizationId}`,
        relation: "organization",
        object: `workspace:${organizationId}`
      }, {
        user: `workspace:${organizationId}`,
        relation: "workspace",
        object: `project:${projectId}`
      }], accessToken ?? void 0);
    if (!result.success) {
      if (isTransactionalSyncMode()) throw Error(`AuthZ sync failed: ${result.error}`);
      console.warn(`[AuthZ] tuple sync failed (non-transactional): ${result.error}`);
    }
  });
  return $result;
};
function oldPlan21(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan22.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan22)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper20(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const DEFAULT_COLUMNS = [{
  title: "Backlog",
  icon: "emoji:\uD83C\uDF11"
}, {
  title: "To Do",
  icon: "emoji:\uD83C\uDF12"
}, {
  title: "In Progress",
  icon: "emoji:\uD83C\uDF13"
}, {
  title: "Awaiting Review",
  icon: "emoji:\uD83C\uDF16"
}, {
  title: "Done",
  icon: "emoji:\uD83C\uDF15"
}];
const planWrapper21 = plan => {
  const $result = plan();
  if (!$result) return $result;
  const $db = context().get("db"),
    $projectId = $result.getStepForKey("result").get("id");
  sideEffect([$projectId, $db], async ([projectId, db]) => {
    if (!projectId) return;
    const indices = generateNKeysBetween(null, null, DEFAULT_COLUMNS.length);
    await db.insert(columns).values(DEFAULT_COLUMNS.map((col, i) => ({
      title: col.title,
      index: indices[i],
      icon: col.icon,
      projectId
    })));
  });
  return $result;
};
function oldPlan20(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan21.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan21)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper21(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper22 = plan => {
  const $result = plan();
  if (!$result) return $result;
  const $db = context().get("db"),
    $observer = context().get("observer"),
    $projectId = $result.getStepForKey("result").get("id");
  sideEffect([$projectId, $db, $observer], async ([projectId, db, observer]) => {
    if (!projectId || !observer?.id) return;
    await db.insert(userPreferences).values({
      userId: observer.id,
      projectId
    }).onConflictDoNothing();
  });
  return $result;
};
function oldPlan19(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan20.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan20)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper22(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper23 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = $result.get("result").get("id"),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["projects"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("direct")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "project",
          action: "created",
          nameColumn: "name",
          orgVia: "direct"
        }, id, row, observer)),
        row = await lookup();
      if (row) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit project.created:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit project.created:`, error);
    }
  });
  return $result;
};
function oldPlan18(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan19.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan19)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper23(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper24 = (plan, $record) => {
  if (!false) return plan();
  const $db = context().get("db");
  sideEffect([$record, $db], async ([record, db]) => {
    if (!record?.id) return;
    const project = await db.query.projects.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, record.id);
      }
    });
    if (project) await indexProject(project);
  });
  return plan();
};
function oldPlan25(_, args) {
  const $insert = pgInsertSingle(spec_resource_project_columnPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper25 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "projectColumn"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const organizationId = input.organizationId;
      if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
function oldPlan26(_, args) {
  const $insert = pgInsertSingle(spec_resource_project_linkPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper26 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "projectLink"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectId = input.projectId;
      if (!(await checkPermission(observer.identityProviderId, "project", projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
function oldPlan31(_, args) {
  const $insert = pgInsertSingle(spec_resource_taskPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper27 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "task"]),
    $patch = constant(null),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $withPgClient = context().get("withPgClient"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken"),
    $checkedProjectId = sideEffect([$input, $patch, $observer, $db, $withPgClient, $authzCache, $accessToken], async ([input, patch, observer, db, withPgClient, authzCache, accessToken]) => {
      if (!observer) throw Error("Unauthorized");
      if (!accessToken) throw Error("Unauthorized");
      {
        const {
          projectId,
          columnId,
          authorId
        } = input;
        if (authorId !== void 0 && authorId !== observer.id) throw Error("Unauthorized");
        if (!(await checkPermission(observer.identityProviderId, "project", projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
        const project = await db.query.projects.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, projectId);
          }
        });
        if (!project) throw Error("Project not found");
        if ((await db.query.columns.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, columnId);
          },
          columns: {
            projectId: !0
          }
        }))?.projectId !== projectId) throw Error("Column not found");
        const totalTasks = await withPgClient(null, async client => {
          return (await client.query({
            text: `SELECT count(*)::int as total FROM task
                         INNER JOIN project ON task.project_id = project.id
                         WHERE project.organization_id = $1`,
            values: [project.organizationId]
          })).rows[0]?.total ?? 0;
        });
        if (!(await isWithinLimit({
          organizationId: project.organizationId
        }, FEATURE_KEYS.MAX_TASKS, totalTasks, billingBypassOrgIds))) throw Error("Maximum number of tasks reached");
      }
      return null;
    });
  const $author = lambda([$input, $observer], ([input, observer]) => input?.authorId === void 0 ? observer?.id ?? null : void 0),
    $result = plan();
  $result.getStepForKey("result").set("author_id", $author);
  return $result;
};
function oldPlan30(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan31.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createTask, but that function did not return a step!
${String(oldPlan31)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper27(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields4 = ["content", "description"];
const planWrapper28 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "task"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields4) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan29(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan30.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createTask, but that function did not return a step!
${String(oldPlan30)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper28(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper29 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = $result.get("result").get("id"),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["tasks"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("project")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "task",
          action: "created",
          nameColumn: "number",
          orgVia: "project"
        }, id, row, observer)),
        row = await lookup();
      if (row) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit task.created:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit task.created:`, error);
    }
  });
  return $result;
};
function oldPlan28(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan29.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createTask, but that function did not return a step!
${String(oldPlan29)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper29(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper30 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $taskId = $result.get("result").get("id"),
    $input = fieldArgs.getRaw(["input", "task"]),
    $observer = context().get("observer"),
    $organizations = context().get("organizations"),
    $db = context().get("db");
  sideEffect([$taskId, $input, $observer, $organizations, $db], ([taskId, input, observer, organizations, db]) => {
    if (!taskId) return;
    const {
      description
    } = input ?? {};
    if (!description) return;
    notifyNewMentions({
      db,
      actor: observer ? {
        id: observer.id,
        name: observer.name
      } : null,
      organizations,
      taskId,
      source: "description",
      before: null,
      after: description
    });
  });
  return $result;
};
function oldPlan27(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan28.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createTask, but that function did not return a step!
${String(oldPlan28)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper30(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper31 = (plan, $record) => {
  if (!false) return plan();
  const $db = context().get("db");
  sideEffect([$record, $db], async ([record, db]) => {
    if (!record?.id) return;
    const task = await db.query.tasks.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, record.id);
      },
      with: {
        project: !0
      }
    });
    if (task?.project) await indexTask(task, task.project.organizationId);
  });
  return plan();
};
function oldPlan33(_, args) {
  const $insert = pgInsertSingle(spec_resource_task_labelPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper32 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "taskLabel"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    const {
        taskId,
        labelId
      } = input,
      task = await db.query.tasks.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, taskId);
        },
        columns: {
          projectId: !0,
          authorId: !0
        },
        with: {
          project: {
            columns: {
              organizationId: !0
            }
          }
        }
      });
    if (!task) throw Error("Task not found");
    if (!(await checkPermission(observer.identityProviderId, "project", task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
    if (task.authorId !== observer.id) {
      if (!(await checkPermission(observer.identityProviderId, "project", task.projectId, "editor", accessToken, authzCache))) throw Error("Unauthorized");
    }
    const label = await db.query.labels.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, labelId);
        },
        columns: {
          projectId: !0,
          organizationId: !0
        }
      }),
      inScope = label?.projectId ? label.projectId === task.projectId : label?.organizationId === task.project.organizationId;
    if (!label || !inScope) throw Error("Label not found");
  });
  return plan();
};
function oldPlan32(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan33.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.createTaskLabel, but that function did not return a step!
${String(oldPlan33)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper32(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const taskIdPath2 = ["input", "taskLabel", "taskId"];
const assocIdPath2 = ["input", "taskLabel", "labelId"];
const planWrapper33 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $taskId = fieldArgs.getRaw(taskIdPath2),
    $assocId = fieldArgs.getRaw(assocIdPath2),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $taskId, $assocId, $observer, $db], async ([, taskId, assocId, observer, db]) => {
    if (!taskId) return;
    try {
      const row = await db.query.tasks.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, taskId);
          },
          with: resourceEventWith("project")
        }),
        assocRepo = db.query["labels"],
        assocColumns = {
          name: !0
        };
      let assoc = assocId && assocRepo ? await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, assocId);
        },
        columns: assocColumns
      }) : null;
      if (!assoc && assocId && assocRepo && false) assoc = await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.identityProviderId, assocId);
        },
        columns: assocColumns
      });
      const name = assoc?.name ?? null,
        personId = assoc?.identityProviderId ?? null;
      await events.emit(buildResourceEvent({
        entity: "task_label",
        action: "created",
        nameColumn: null,
        orgVia: "project"
      }, taskId, row, observer, buildAssocChange("task_label", "created", name, personId)));
    } catch (error) {
      console.error(`[Events] Failed to emit task_label.created:`, error);
    }
  });
  return $result;
};
function oldPlan34(_, args) {
  const $insert = pgInsertSingle(spec_resource_userPgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper34 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "user"]),
    $observer = context().get("observer");
  sideEffect([$input, $observer], async ([input, observer]) => {
    if (!observer) throw Error("Unauthorized");
    throw Error("Unauthorized");
  });
  return plan();
};
function oldPlan35(_, args) {
  const $insert = pgInsertSingle(spec_resource_user_preferencePgResource);
  args.apply($insert);
  return object({
    result: $insert
  });
}
const planWrapper35 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "userPreference"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $organizations = context().get("organizations"),
    $apiTokenPrincipal = context().get("apiTokenPrincipal");
  sideEffect([$input, $observer, $db, $organizations, $apiTokenPrincipal], async ([input, observer, db, organizations, apiTokenPrincipal]) => {
    if (!observer) throw Error("Unauthorized");
    {
      const {
        userId,
        projectId
      } = input;
      if (userId !== observer.id) throw Error("Unauthorized");
      const project = await db.query.projects.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, projectId);
          },
          columns: {
            organizationId: !0,
            isPublic: !0
          }
        }),
        readerOrgIds = apiTokenPrincipal ? [apiTokenPrincipal.organizationId] : (organizations ?? []).map(org => org.id);
      if (!project || !(project.isPublic || readerOrgIds.includes(project.organizationId))) throw Error("Project not found");
    }
  });
  return plan();
};
const oldPlan38 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_columnPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper36 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const column = await db.query.columns.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          projectId: !0
        }
      });
      if (!column) throw Error("Column not found");
      if (!(await checkPermission(observer.identityProviderId, "project", column.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
function oldPlan37(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan38.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateColumn, but that function did not return a step!
${String(oldPlan38)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper36(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields5 = ["title"];
const planWrapper37 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "patch"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields5) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan36(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan37.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateColumn, but that function did not return a step!
${String(oldPlan37)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper37(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper38 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["columns"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("project")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "column",
          action: "updated",
          nameColumn: "title",
          orgVia: "project"
        }, id, row, observer)),
        row = await lookup();
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit column.updated:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit column.updated:`, error);
    }
  });
  return $result;
};
function applyInputToUpdateOrDelete(_, $object) {
  return $object;
}
const oldPlan39 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_emojiPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper39 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const emoji = await db.query.emojis.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          userId: !0
        },
        with: {
          post: {
            with: {
              task: {
                columns: {
                  projectId: !0
                }
              }
            }
          }
        }
      });
      if (!emoji) throw Error("Emoji not found");
      if (!(await checkPermission(observer.identityProviderId, "project", emoji.post.task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
      if (emoji.userId !== observer.id) {
        if (!(await checkPermission(observer.identityProviderId, "project", emoji.post.task.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      }
    }
  });
  return plan();
};
const oldPlan41 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_labelPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper40 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const label = await db.query.labels.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          projectId: !0,
          organizationId: !0
        }
      });
      if (!label) throw Error("Label not found");
      if (label.projectId) {
        if (!(await checkPermission(observer.identityProviderId, "project", label.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      } else if (label.organizationId) {
        if (!(await checkPermission(observer.identityProviderId, "organization", label.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      } else throw Error("Label has no scope");
    }
  });
  return plan();
};
function oldPlan40(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan41.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateLabel, but that function did not return a step!
${String(oldPlan41)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper40(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper41 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["labels"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("direct")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "label",
          action: "updated",
          nameColumn: "name",
          orgVia: "direct"
        }, id, row, observer)),
        row = await lookup();
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit label.updated:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit label.updated:`, error);
    }
  });
  return $result;
};
const oldPlan42 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_notification_preferencePgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper42 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$input, $observer, $db], async ([input, observer, db]) => {
    if (!observer) throw Error("Unauthorized");
    {
      const preference = await db.query.notificationPreferences.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        }
      });
      if (!preference) throw Error("Not found");
      if (preference.userId !== observer.id) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan47 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_postPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper43 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const post = await db.query.posts.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          authorId: !0
        },
        with: {
          task: {
            columns: {
              projectId: !0
            }
          }
        }
      });
      if (!post) throw Error("Post not found");
      if (!(await checkPermission(observer.identityProviderId, "project", post.task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
      if (post.authorId !== observer.id) {
        if (!(await checkPermission(observer.identityProviderId, "project", post.task.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      }
    }
  });
  return plan();
  const $author = lambda([$input, $observer], ([input, observer]) => input?.authorId === void 0 ? observer?.id ?? null : void 0),
    $result = plan();
  $result.getStepForKey("result").set("author_id", $author);
  return $result;
};
function oldPlan46(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan47.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updatePost, but that function did not return a step!
${String(oldPlan47)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper43(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields6 = ["title", "description"];
const planWrapper44 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "patch"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields6) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan45(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan46.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updatePost, but that function did not return a step!
${String(oldPlan46)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper44(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper45 = (plan, _, fieldArgs) => {
  const $deletedPost = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedPost, $observer, $db], async ([result, rowId, deletedPost, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const lookup = () => db.query.posts.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("task")
        }),
        send = async post => {
          const taskId = post?.taskId;
          if (!taskId) return;
          await events.emit(buildResourceEvent({
            entity: "post",
            action: "updated",
            nameColumn: null,
            orgVia: "task"
          }, taskId, post, observer));
        },
        post = await lookup();
      if (post || true) {
        await send(post);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit post.updated:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit post.updated:`, error);
    }
  });
  return $result;
};
function oldPlan44(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan45.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updatePost, but that function did not return a step!
${String(oldPlan45)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper45(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper46 = (plan, _, fieldArgs) => {
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $patch = fieldArgs.getRaw(["input", "patch"]),
    $db = context().get("db"),
    $before = sideEffect([$rowId, $patch, $db], async ([rowId, patch, db]) => {
      if (!rowId || !patch || !("description" in patch)) return null;
      try {
        const post = await db.query.posts.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, rowId);
          },
          columns: {
            taskId: !0,
            description: !0
          }
        });
        return post ? {
          taskId: post.taskId,
          description: post.description
        } : null;
      } catch (error) {
        console.error(`[Notifications] Failed to read post before edit:`, error);
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $observer = context().get("observer"),
    $organizations = context().get("organizations");
  sideEffect([$result, $before, $patch, $observer, $organizations, $db], ([result, before, patch, observer, organizations, db]) => {
    if (!result || !before) return;
    const after = patch.description;
    notifyNewMentions({
      db,
      actor: observer ? {
        id: observer.id,
        name: observer.name
      } : null,
      organizations,
      taskId: before.taskId,
      source: "comment",
      before: before.description,
      after
    });
  });
  return $result;
};
function oldPlan43(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan44.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updatePost, but that function did not return a step!
${String(oldPlan44)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper46(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const oldPlan52 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_projectPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper48 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $patch = fieldArgs.getRaw(["input", "patch"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $withPgClient = context().get("withPgClient"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $patch, $observer, $db, $withPgClient, $authzCache, $accessToken], async ([input, patch, observer, db, withPgClient, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectId = input;
      if (!(await checkPermission(observer.identityProviderId, "project", projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      const targetProjectColumnId = patch?.projectColumnId;
      if (targetProjectColumnId) {
        const [project, projectColumn] = await Promise.all([db.query.projects.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, projectId);
          },
          columns: {
            organizationId: !0
          }
        }), db.query.projectColumns.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, targetProjectColumnId);
          },
          columns: {
            organizationId: !0
          }
        })]);
        if (!project) throw Error("Project not found");
        if (projectColumn?.organizationId !== project.organizationId) throw Error("Project column not found");
      }
    }
  });
  return plan();
};
function oldPlan51(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan52.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateProject, but that function did not return a step!
${String(oldPlan52)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper48(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields7 = ["description"];
const planWrapper49 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "patch"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields7) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan50(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan51.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateProject, but that function did not return a step!
${String(oldPlan51)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper49(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper50 = (plan, _, fieldArgs) => {
  const $deletedRow = constant(null),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["projects"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("direct")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "project",
          action: "updated",
          nameColumn: "name",
          orgVia: "direct"
        }, id, row, observer)),
        row = await lookup();
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit project.updated:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit project.updated:`, error);
    }
  });
  return $result;
};
function oldPlan49(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan50.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateProject, but that function did not return a step!
${String(oldPlan50)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper50(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper51 = (plan, _, fieldArgs) => {
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $patch = fieldArgs.getRaw(["input", "patch"]),
    $db = context().get("db"),
    $old = sideEffect([$rowId, $patch, $db], async ([rowId, patch, db]) => {
      const p = patch;
      if (!rowId || !p || !("image" in p || "background" in p)) return;
      return (await db.query.projects.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, rowId);
        },
        columns: {
          image: !0,
          background: !0
        }
      })) ?? void 0;
    }),
    $result = plan();
  if (!$result) return $result;
  sideEffect([$result, $old, $patch], async ([result, old, patch]) => {
    if (!result) return;
    await cleanupDereferencedMedia(old, patch);
  });
  return $result;
};
function oldPlan48(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan49.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateProject, but that function did not return a step!
${String(oldPlan49)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper51(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const oldPlan53 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_project_columnPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper53 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectColumn = await db.query.projectColumns.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          organizationId: !0
        }
      });
      if (!projectColumn) throw Error("Project column not found");
      if (!(await checkPermission(observer.identityProviderId, "organization", projectColumn.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan54 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_project_linkPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper54 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectLink = await db.query.projectLinks.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          projectId: !0
        }
      });
      if (!projectLink) throw Error("Project link not found");
      if (!(await checkPermission(observer.identityProviderId, "project", projectLink.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan55 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_settingsPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper55 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    const settings = await db.query.settings.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, input);
      },
      columns: {
        organizationId: !0
      }
    });
    if (!settings) throw Error("Settings not found");
    if (!(await checkPermission(observer.identityProviderId, "organization", settings.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
  });
  return plan();
};
const oldPlan60 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_taskPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper56 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $patch = fieldArgs.getRaw(["input", "patch"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $withPgClient = context().get("withPgClient"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken"),
    $checkedProjectId = sideEffect([$input, $patch, $observer, $db, $withPgClient, $authzCache, $accessToken], async ([input, patch, observer, db, withPgClient, authzCache, accessToken]) => {
      if (!observer) throw Error("Unauthorized");
      if (!accessToken) throw Error("Unauthorized");
      {
        const task = await db.query.tasks.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, input);
          },
          columns: {
            projectId: !0,
            authorId: !0
          }
        });
        if (!task) throw Error("Task not found");
        const isAuthor = task.authorId === observer.id;
        if (!(await ((await checkPermission(observer.identityProviderId, "project", task.projectId, "member", accessToken, authzCache)) && (isAuthor || (await checkPermission(observer.identityProviderId, "project", task.projectId, "editor", accessToken, authzCache)))))) throw Error("Unauthorized");
        const {
          columnId: targetColumnId
        } = patch ?? {};
        if (targetColumnId) {
          if ((await db.query.columns.findFirst({
            where(table, {
              eq
            }) {
              return eq(table.id, targetColumnId);
            },
            columns: {
              projectId: !0
            }
          }))?.projectId !== task.projectId) throw Error("Column not found");
        }
        return task.projectId;
      }
      return null;
    });
  {
    const $result = plan();
    $result.getStepForKey("result").wrap([$input, $checkedProjectId], [], async (run, pgClient, [taskId, checkedProjectId]) => {
      const {
        rows
      } = await pgClient.query({
        text: "SELECT project_id FROM task WHERE id = $1 FOR UPDATE",
        values: [taskId]
      });
      if (rows[0] && rows[0].project_id !== checkedProjectId) throw Error("The task was moved by someone else; try again");
      return run(pgClient);
    });
    return $result;
  }
  const $author = lambda([$input, $observer], ([input, observer]) => input?.authorId === void 0 ? observer?.id ?? null : void 0),
    $result = plan();
  $result.getStepForKey("result").set("author_id", $author);
  return $result;
};
function oldPlan59(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan60.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateTask, but that function did not return a step!
${String(oldPlan60)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper56(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const fields8 = ["content", "description"];
const planWrapper57 = (plan, _, fieldArgs) => {
  const $source = fieldArgs.getRaw(["input", "patch"]);
  sideEffect([$source], async ([source]) => {
    const row = source;
    if (!row) return;
    for (const field of fields8) {
      const value = row[field];
      if (typeof value !== "string" || !value) continue;
      const result = await moderateText(value);
      if (shouldBlock(result)) throw new GraphQLError("This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.", {
        extensions: {
          code: "CONTENT_REFUSED"
        }
      });
    }
  });
  return plan();
};
function oldPlan58(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan59.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateTask, but that function did not return a step!
${String(oldPlan59)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper57(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const PRIORITY_LABELS = {
  low: "Low",
  medium: "Medium",
  high: "High"
};
const dueDateInstant = value => {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  const iso = value.trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"),
    time = new Date(iso).getTime();
  return Number.isNaN(time) ? null : time;
};
const allDayKey = value => {
  const time = dueDateInstant(value);
  if (time === null) return String(value).slice(0, 10);
  return new Date(time + 43200000).toISOString().slice(0, 10);
};
const buildTaskChanges = (patch, columnTitle) => {
  if (!patch) return [];
  const changes = [];
  if ("columnId" in patch) changes.push({
    field: "status",
    label: columnTitle ? `moved this task to ${columnTitle}` : "moved this task"
  });
  if ("priority" in patch) {
    const priority = String(patch.priority ?? "");
    changes.push({
      field: "priority",
      label: `set priority to ${PRIORITY_LABELS[priority] ?? priority}`
    });
  }
  if ("dueDate" in patch) {
    const time = patch.dueHasTime === !0 ? dueDateInstant(patch.dueDate) : null,
      day = time !== null ? `${new Date(time).toISOString().slice(0, 16).replace("T", " ")} UTC` : patch.dueDate ? allDayKey(patch.dueDate) : null;
    changes.push({
      field: "dueDate",
      label: day ? `set the due date to ${day}` : "cleared the due date"
    });
  }
  if ("content" in patch) changes.push({
    field: "content",
    label: "renamed this task"
  });
  if ("description" in patch) changes.push({
    field: "description",
    label: "edited the description"
  });
  return changes;
};
const effectiveTaskPatch = (patch, before) => {
  if (!patch) return {};
  if (!before) return patch;
  const text = value => String(value ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(),
    instant = value => {
      if (value == null || value === "") return null;
      const iso = String(value).replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"),
        time = new Date(iso).getTime();
      return Number.isNaN(time) ? null : time;
    },
    unchanged = (key, value) => {
      switch (key) {
        case "content":
          return text(value) === text(before.content);
        case "description":
          return (value ?? "") === (before.description ?? "");
        case "priority":
          return value === before.priority;
        case "dueDate":
          return instant(value) === instant(before.dueDate);
        case "columnId":
          return value === before.columnId;
        default:
          return !1;
      }
    };
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => !unchanged(key, value)));
};
const planWrapper58 = (plan, _, fieldArgs) => {
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $patch = fieldArgs.getRaw(["input", "patch"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $before = sideEffect([$rowId, $db], async ([rowId, db]) => {
      if (!rowId) return null;
      try {
        return (await db.query.tasks.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, rowId);
          },
          columns: {
            content: !0,
            description: !0,
            priority: !0,
            dueDate: !0,
            columnId: !0
          }
        })) ?? null;
      } catch (error) {
        console.error("[Events] Failed to read task before update:", error);
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  sideEffect([$result, $rowId, $patch, $before, $observer, $db], async ([result, rowId, patch, before, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const row = await db.query.tasks.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("project")
        }),
        rawPatch = patch ?? {},
        patchObj = effectiveTaskPatch(rawPatch, before);
      if (Object.keys(rawPatch).length > 0 && Object.keys(patchObj).length === 0) return;
      let columnTitle = null;
      if ("columnId" in patchObj && patchObj.columnId) columnTitle = (await db.query.columns.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, patchObj.columnId);
        },
        columns: {
          title: !0
        }
      }))?.title ?? null;
      await events.emit(buildResourceEvent({
        entity: "task",
        action: "updated",
        nameColumn: "number",
        orgVia: "project"
      }, id, row, observer, buildTaskChanges(patchObj, columnTitle)));
    } catch (error) {
      console.error("[Events] Failed to emit task.updated:", error);
    }
  });
  return $result;
};
function oldPlan57(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan58.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateTask, but that function did not return a step!
${String(oldPlan58)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper58(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper59 = (plan, _, fieldArgs) => {
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $patch = fieldArgs.getRaw(["input", "patch"]),
    $db = context().get("db"),
    $before = sideEffect([$rowId, $patch, $db], async ([rowId, patch, db]) => {
      if (!rowId || !patch || !("description" in patch)) return null;
      try {
        {
          const task = await db.query.tasks.findFirst({
            where(table, {
              eq
            }) {
              return eq(table.id, rowId);
            },
            columns: {
              id: !0,
              description: !0
            }
          });
          return task ? {
            taskId: task.id,
            description: task.description
          } : null;
        }
        const post = await db.query.posts.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, rowId);
          },
          columns: {
            taskId: !0,
            description: !0
          }
        });
        return post ? {
          taskId: post.taskId,
          description: post.description
        } : null;
      } catch (error) {
        console.error(`[Notifications] Failed to read task before edit:`, error);
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $observer = context().get("observer"),
    $organizations = context().get("organizations");
  sideEffect([$result, $before, $patch, $observer, $organizations, $db], ([result, before, patch, observer, organizations, db]) => {
    if (!result || !before) return;
    const after = patch.description;
    notifyNewMentions({
      db,
      actor: observer ? {
        id: observer.id,
        name: observer.name
      } : null,
      organizations,
      taskId: before.taskId,
      source: "description",
      before: before.description,
      after
    });
  });
  return $result;
};
function oldPlan56(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan57.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.updateTask, but that function did not return a step!
${String(oldPlan57)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper59(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const oldPlan61 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_userPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper61 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer");
  sideEffect([$input, $observer], async ([input, observer]) => {
    if (!observer) throw Error("Unauthorized");
    if (input !== observer.id) throw Error("Unauthorized");
  });
  return plan();
};
const oldPlan62 = (_$root, args) => {
  const $update = pgUpdateSingle(spec_resource_user_preferencePgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($update);
  return object({
    result: $update
  });
};
const planWrapper62 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $organizations = context().get("organizations"),
    $apiTokenPrincipal = context().get("apiTokenPrincipal");
  sideEffect([$input, $observer, $db, $organizations, $apiTokenPrincipal], async ([input, observer, db, organizations, apiTokenPrincipal]) => {
    if (!observer) throw Error("Unauthorized");
    {
      const preference = await db.query.userPreferences.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        }
      });
      if (!preference) throw Error("Not found");
      if (preference.userId !== observer.id) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan65 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_assigneePgResource, {
    task_id: args.getRaw(['input', "taskId"]),
    user_id: args.getRaw(['input', "userId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper63 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input"]),
    $db = context().get("db");
  sideEffect([$input, $db], async ([input, db]) => {
    const deleteInput = input,
      inputUserId = deleteInput.userId;
    if (await db.query.users.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, inputUserId);
      },
      columns: {
        id: !0
      }
    })) return;
    const userByIdp = await db.query.users.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.identityProviderId, inputUserId);
      },
      columns: {
        id: !0
      }
    });
    if (!userByIdp) throw Error("Cannot find this user - they may not have signed in to this application yet.");
    deleteInput.userId = userByIdp.id;
  });
  return plan();
};
function oldPlan64(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan65.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteAssignee, but that function did not return a step!
${String(oldPlan65)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper63(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper64 = (plan, _, fieldArgs) => {
  const $taskId = fieldArgs.getRaw(["input", "taskId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$taskId, $observer, $db, $authzCache, $accessToken], async ([taskId, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    const task = await db.query.tasks.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, taskId);
      },
      columns: {
        projectId: !0
      }
    });
    if (!task) throw Error("Task not found");
    if (!(await checkPermission(observer.identityProviderId, "project", task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
  });
  return plan();
};
function oldPlan63(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan64.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteAssignee, but that function did not return a step!
${String(oldPlan64)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper64(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const taskIdPath3 = ["input", "taskId"];
const assocIdPath3 = ["input", "userId"];
const planWrapper65 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $taskId = fieldArgs.getRaw(taskIdPath3),
    $assocId = fieldArgs.getRaw(assocIdPath3),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $taskId, $assocId, $observer, $db], async ([, taskId, assocId, observer, db]) => {
    if (!taskId) return;
    try {
      const row = await db.query.tasks.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, taskId);
          },
          with: resourceEventWith("project")
        }),
        assocRepo = db.query["users"],
        assocColumns = {
          name: !0,
          identityProviderId: !0
        };
      let assoc = assocId && assocRepo ? await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, assocId);
        },
        columns: assocColumns
      }) : null;
      if (!assoc && assocId && assocRepo) assoc = await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.identityProviderId, assocId);
        },
        columns: assocColumns
      });
      const name = assoc?.name ?? null,
        personId = assoc?.identityProviderId ?? null;
      await events.emit(buildResourceEvent({
        entity: "assignee",
        action: "deleted",
        nameColumn: null,
        orgVia: "project"
      }, taskId, row, observer, buildAssocChange("assignee", "deleted", name, personId)));
    } catch (error) {
      console.error(`[Events] Failed to emit assignee.deleted:`, error);
    }
  });
  return $result;
};
const oldPlan67 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_columnPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper66 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const column = await db.query.columns.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          projectId: !0
        }
      });
      if (!column) throw Error("Column not found");
      if (!(await checkPermission(observer.identityProviderId, "project", column.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
function oldPlan66(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan67.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteColumn, but that function did not return a step!
${String(oldPlan67)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper66(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper67 = (plan, _, fieldArgs) => {
  const $deletedRow = sideEffect([fieldArgs.getRaw(["input", "rowId"]), context().get("db")], async ([rowId, db]) => {
      try {
        const repo = db.query["columns"];
        if (!repo || !rowId) return null;
        return await repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, rowId);
          },
          with: resourceEventWith("project")
        });
      } catch {
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["columns"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("project")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "column",
          action: "deleted",
          nameColumn: "title",
          orgVia: "project"
        }, id, row, observer)),
        row = deletedRow;
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit column.deleted:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit column.deleted:`, error);
    }
  });
  return $result;
};
const oldPlan68 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_emojiPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper68 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const emoji = await db.query.emojis.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          userId: !0
        },
        with: {
          post: {
            with: {
              task: {
                columns: {
                  projectId: !0
                }
              }
            }
          }
        }
      });
      if (!emoji) throw Error("Emoji not found");
      if (!(await checkPermission(observer.identityProviderId, "project", emoji.post.task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
      if (emoji.userId !== observer.id) {
        if (!(await checkPermission(observer.identityProviderId, "project", emoji.post.task.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      }
    }
  });
  return plan();
};
const oldPlan70 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_labelPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper69 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const label = await db.query.labels.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          projectId: !0,
          organizationId: !0
        }
      });
      if (!label) throw Error("Label not found");
      if (label.projectId) {
        if (!(await checkPermission(observer.identityProviderId, "project", label.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      } else if (label.organizationId) {
        if (!(await checkPermission(observer.identityProviderId, "organization", label.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      } else throw Error("Label has no scope");
    }
  });
  return plan();
};
function oldPlan69(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan70.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteLabel, but that function did not return a step!
${String(oldPlan70)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper69(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper70 = (plan, _, fieldArgs) => {
  const $deletedRow = sideEffect([fieldArgs.getRaw(["input", "rowId"]), context().get("db")], async ([rowId, db]) => {
      try {
        const repo = db.query["labels"];
        if (!repo || !rowId) return null;
        return await repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, rowId);
          },
          with: resourceEventWith("direct")
        });
      } catch {
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["labels"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("direct")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "label",
          action: "deleted",
          nameColumn: "name",
          orgVia: "direct"
        }, id, row, observer)),
        row = deletedRow;
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit label.deleted:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit label.deleted:`, error);
    }
  });
  return $result;
};
const oldPlan71 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_notification_preferencePgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper71 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$input, $observer, $db], async ([input, observer, db]) => {
    if (!observer) throw Error("Unauthorized");
    {
      const preference = await db.query.notificationPreferences.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        }
      });
      if (!preference) throw Error("Not found");
      if (preference.userId !== observer.id) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan74 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_postPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper72 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const post = await db.query.posts.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          authorId: !0
        },
        with: {
          task: {
            columns: {
              projectId: !0
            }
          }
        }
      });
      if (!post) throw Error("Post not found");
      if (!(await checkPermission(observer.identityProviderId, "project", post.task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
      if (post.authorId !== observer.id) {
        if (!(await checkPermission(observer.identityProviderId, "project", post.task.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      }
    }
  });
  return plan();
  const $author = lambda([$input, $observer], ([input, observer]) => input?.authorId === void 0 ? observer?.id ?? null : void 0),
    $result = plan();
  $result.getStepForKey("result").set("author_id", $author);
  return $result;
};
function oldPlan73(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan74.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deletePost, but that function did not return a step!
${String(oldPlan74)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper72(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper73 = (plan, _, fieldArgs) => {
  const $deletedPost = sideEffect([fieldArgs.getRaw(["input", "rowId"]), context().get("db")], async ([rowId, db]) => {
      try {
        if (!rowId) return null;
        return (await db.query.posts.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, rowId);
          },
          with: resourceEventWith("task")
        })) ?? null;
      } catch {
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedPost, $observer, $db], async ([result, rowId, deletedPost, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const lookup = () => db.query.posts.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("task")
        }),
        send = async post => {
          const taskId = post?.taskId;
          if (!taskId) return;
          await events.emit(buildResourceEvent({
            entity: "post",
            action: "deleted",
            nameColumn: null,
            orgVia: "task"
          }, taskId, post, observer));
        },
        post = deletedPost;
      if (post || true) {
        await send(post);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit post.deleted:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit post.deleted:`, error);
    }
  });
  return $result;
};
function oldPlan72(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan73.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deletePost, but that function did not return a step!
${String(oldPlan73)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper73(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper74 = (plan, _, fieldArgs) => {
  if (!false) return plan();
  const $input = fieldArgs.getRaw(["input", "rowId"]);
  sideEffect([$input], async ([postId]) => {
    if (postId) await deleteCommentFromIndex(postId);
  });
  return plan();
};
const oldPlan79 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_projectPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper75 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $patch = constant(null),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $withPgClient = context().get("withPgClient"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $patch, $observer, $db, $withPgClient, $authzCache, $accessToken], async ([input, patch, observer, db, withPgClient, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectId = input;
      if (!(await checkPermission(observer.identityProviderId, "project", projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
      const targetProjectColumnId = patch?.projectColumnId;
    }
  });
  return plan();
};
function oldPlan78(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan79.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteProject, but that function did not return a step!
${String(oldPlan79)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper75(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper76 = (plan, _, _fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $accessToken = context().get("accessToken"),
    $deleteStep = $result.getStepForKey("result"),
    $projectId = $deleteStep.get("id"),
    $organizationId = $deleteStep.get("organization_id");
  sideEffect([$projectId, $organizationId, $accessToken], async ([projectId, organizationId, accessToken]) => {
    if (!projectId || !organizationId) return;
    if (!isAuthzEnabled()) return;
    const result = await deleteTuples([{
      user: `workspace:${organizationId}`,
      relation: "workspace",
      object: `project:${projectId}`
    }], accessToken ?? void 0);
    if (!result.success) {
      if (isTransactionalSyncMode()) throw Error(`AuthZ sync failed: ${result.error}`);
      console.warn(`[AuthZ] tuple sync failed (non-transactional): ${result.error}`);
    }
  });
  return $result;
};
function oldPlan77(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan78.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteProject, but that function did not return a step!
${String(oldPlan78)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper76(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper77 = (plan, _, fieldArgs) => {
  const $deletedRow = sideEffect([fieldArgs.getRaw(["input", "rowId"]), context().get("db")], async ([rowId, db]) => {
      try {
        const repo = db.query["projects"];
        if (!repo || !rowId) return null;
        return await repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, rowId);
          },
          with: resourceEventWith("direct")
        });
      } catch {
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["projects"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("direct")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "project",
          action: "deleted",
          nameColumn: "name",
          orgVia: "direct"
        }, id, row, observer)),
        row = deletedRow;
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit project.deleted:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit project.deleted:`, error);
    }
  });
  return $result;
};
function oldPlan76(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan77.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteProject, but that function did not return a step!
${String(oldPlan77)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper77(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper78 = (plan, _, fieldArgs) => {
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $db = context().get("db"),
    $old = sideEffect([$rowId, $db], async ([rowId, db]) => {
      if (!rowId) return;
      const project = await db.query.projects.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, rowId);
        },
        columns: {
          image: !0,
          background: !0
        }
      });
      if (!project) return;
      const stored = await db.query.projectMedia.findMany({
        where(fields, operators) {
          return operators.eq(fields.projectId, rowId);
        },
        columns: {
          storageKey: !0
        }
      });
      return {
        ...project,
        storedKeys: stored.map(row => row.storageKey)
      };
    }),
    $result = plan();
  if (!$result) return $result;
  sideEffect([$result, $old], async ([result, old]) => {
    if (!result) return;
    await cleanupAllProjectMedia(old);
  });
  return $result;
};
function oldPlan75(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan76.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteProject, but that function did not return a step!
${String(oldPlan76)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper78(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper79 = (plan, _, fieldArgs) => {
  if (!false) return plan();
  const $input = fieldArgs.getRaw(["input", "rowId"]);
  sideEffect([$input], async ([projectId]) => {
    if (projectId) await deleteProjectFromIndex(projectId);
  });
  return plan();
};
const oldPlan80 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_project_columnPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper80 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectColumn = await db.query.projectColumns.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          organizationId: !0
        }
      });
      if (!projectColumn) throw Error("Project column not found");
      if (!(await checkPermission(observer.identityProviderId, "organization", projectColumn.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan81 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_project_linkPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper81 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$input, $observer, $db, $authzCache, $accessToken], async ([input, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    {
      const projectLink = await db.query.projectLinks.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        },
        columns: {
          projectId: !0
        }
      });
      if (!projectLink) throw Error("Project link not found");
      if (!(await checkPermission(observer.identityProviderId, "project", projectLink.projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
const oldPlan84 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_taskPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper82 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $patch = constant(null),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $withPgClient = context().get("withPgClient"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken"),
    $checkedProjectId = sideEffect([$input, $patch, $observer, $db, $withPgClient, $authzCache, $accessToken], async ([input, patch, observer, db, withPgClient, authzCache, accessToken]) => {
      if (!observer) throw Error("Unauthorized");
      if (!accessToken) throw Error("Unauthorized");
      {
        const task = await db.query.tasks.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, input);
          },
          columns: {
            projectId: !0,
            authorId: !0
          }
        });
        if (!task) throw Error("Task not found");
        const isAuthor = task.authorId === observer.id;
        if (!(await ((await checkPermission(observer.identityProviderId, "project", task.projectId, "member", accessToken, authzCache)) && (isAuthor || (await checkPermission(observer.identityProviderId, "project", task.projectId, "editor", accessToken, authzCache)))))) throw Error("Unauthorized");
        const {
          columnId: targetColumnId
        } = patch ?? {};
        if (targetColumnId) {
          if ((await db.query.columns.findFirst({
            where(table, {
              eq
            }) {
              return eq(table.id, targetColumnId);
            },
            columns: {
              projectId: !0
            }
          }))?.projectId !== task.projectId) throw Error("Column not found");
        }
        return task.projectId;
      }
      return null;
    });
  {
    const $result = plan();
    $result.getStepForKey("result").wrap([$input, $checkedProjectId], [], async (run, pgClient, [taskId, checkedProjectId]) => {
      const {
        rows
      } = await pgClient.query({
        text: "SELECT project_id FROM task WHERE id = $1 FOR UPDATE",
        values: [taskId]
      });
      if (rows[0] && rows[0].project_id !== checkedProjectId) throw Error("The task was moved by someone else; try again");
      return run(pgClient);
    });
    return $result;
  }
  const $author = lambda([$input, $observer], ([input, observer]) => input?.authorId === void 0 ? observer?.id ?? null : void 0),
    $result = plan();
  $result.getStepForKey("result").set("author_id", $author);
  return $result;
};
function oldPlan83(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan84.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteTask, but that function did not return a step!
${String(oldPlan84)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper82(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper83 = (plan, _, fieldArgs) => {
  const $deletedRow = sideEffect([fieldArgs.getRaw(["input", "rowId"]), context().get("db")], async ([rowId, db]) => {
      try {
        const repo = db.query["tasks"];
        if (!repo || !rowId) return null;
        return await repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, rowId);
          },
          with: resourceEventWith("project")
        });
      } catch {
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $rowId = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $rowId, $deletedRow, $observer, $db], async ([result, rowId, deletedRow, observer, db]) => {
    const id = result?.id ?? rowId;
    if (!id) return;
    try {
      const repo = db.query["tasks"];
      if (!repo) return;
      const lookup = () => repo.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, id);
          },
          with: resourceEventWith("project")
        }),
        send = row => events.emit(buildResourceEvent({
          entity: "task",
          action: "deleted",
          nameColumn: "number",
          orgVia: "project"
        }, id, row, observer)),
        row = deletedRow;
      if (row || true) {
        await send(row);
        return;
      }
      (async () => {
        let created = null;
        for (let attempt = 0; !created && attempt < 10; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 300));
          created = await lookup();
        }
        await send(created);
      })().catch(error => {
        console.error(`[Events] Failed to emit task.deleted:`, error);
      });
    } catch (error) {
      console.error(`[Events] Failed to emit task.deleted:`, error);
    }
  });
  return $result;
};
function oldPlan82(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan83.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteTask, but that function did not return a step!
${String(oldPlan83)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper83(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const planWrapper84 = (plan, _, fieldArgs) => {
  if (!false) return plan();
  const $input = fieldArgs.getRaw(["input", "rowId"]);
  sideEffect([$input], async ([taskId]) => {
    if (taskId) await deleteTaskFromIndex(taskId);
  });
  return plan();
};
const oldPlan86 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_task_labelPgResource, {
    task_id: args.getRaw(['input', "taskId"]),
    label_id: args.getRaw(['input', "labelId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper85 = (plan, _, fieldArgs) => {
  const $taskId = fieldArgs.getRaw(["input", "taskId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $authzCache = context().get("authzCache"),
    $accessToken = context().get("accessToken");
  sideEffect([$taskId, $observer, $db, $authzCache, $accessToken], async ([taskId, observer, db, authzCache, accessToken]) => {
    if (!observer) throw Error("Unauthorized");
    if (!accessToken) throw Error("Unauthorized");
    const task = await db.query.tasks.findFirst({
      where(table, {
        eq
      }) {
        return eq(table.id, taskId);
      },
      columns: {
        projectId: !0,
        authorId: !0
      }
    });
    if (!task) throw Error("Task not found");
    if (!(await checkPermission(observer.identityProviderId, "project", task.projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
    if (task.authorId !== observer.id) {
      if (!(await checkPermission(observer.identityProviderId, "project", task.projectId, "editor", accessToken, authzCache))) throw Error("Unauthorized");
    }
  });
  return plan();
};
function oldPlan85(...planParams) {
  const smartPlan = (...overrideParams) => {
      const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
        $prev = oldPlan86.apply(this, args);
      if (!($prev instanceof ExecutableStep)) {
        console.error(`Wrapped a plan function at Mutation.deleteTaskLabel, but that function did not return a step!
${String(oldPlan86)}`);
        throw Error("Wrapped a plan function, but that function did not return a step!");
      }
      args[1].autoApply($prev);
      return $prev;
    },
    [$source, fieldArgs, info] = planParams,
    $newPlan = planWrapper85(smartPlan, $source, fieldArgs, info);
  if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
  if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
  return $newPlan;
}
const taskIdPath4 = ["input", "taskId"];
const assocIdPath4 = ["input", "labelId"];
const planWrapper86 = (plan, _, fieldArgs) => {
  const $result = plan();
  if (!$result) return $result;
  const $taskId = fieldArgs.getRaw(taskIdPath4),
    $assocId = fieldArgs.getRaw(assocIdPath4),
    $observer = context().get("observer"),
    $db = context().get("db");
  sideEffect([$result, $taskId, $assocId, $observer, $db], async ([, taskId, assocId, observer, db]) => {
    if (!taskId) return;
    try {
      const row = await db.query.tasks.findFirst({
          where(fields, operators) {
            return operators.eq(fields.id, taskId);
          },
          with: resourceEventWith("project")
        }),
        assocRepo = db.query["labels"],
        assocColumns = {
          name: !0
        };
      let assoc = assocId && assocRepo ? await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, assocId);
        },
        columns: assocColumns
      }) : null;
      if (!assoc && assocId && assocRepo && false) assoc = await assocRepo.findFirst({
        where(fields, operators) {
          return operators.eq(fields.identityProviderId, assocId);
        },
        columns: assocColumns
      });
      const name = assoc?.name ?? null,
        personId = assoc?.identityProviderId ?? null;
      await events.emit(buildResourceEvent({
        entity: "task_label",
        action: "deleted",
        nameColumn: null,
        orgVia: "project"
      }, taskId, row, observer, buildAssocChange("task_label", "deleted", name, personId)));
    } catch (error) {
      console.error(`[Events] Failed to emit task_label.deleted:`, error);
    }
  });
  return $result;
};
const oldPlan87 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_userPgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper87 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer");
  sideEffect([$input, $observer], async ([input, observer]) => {
    if (!observer) throw Error("Unauthorized");
    if (input !== observer.id) throw Error("Unauthorized");
  });
  return plan();
};
const oldPlan88 = (_$root, args) => {
  const $delete = pgDeleteSingle(spec_resource_user_preferencePgResource, {
    id: args.getRaw(['input', "rowId"])
  });
  args.apply($delete);
  return object({
    result: $delete
  });
};
const planWrapper88 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw(["input", "rowId"]),
    $observer = context().get("observer"),
    $db = context().get("db"),
    $organizations = context().get("organizations"),
    $apiTokenPrincipal = context().get("apiTokenPrincipal");
  sideEffect([$input, $observer, $db, $organizations, $apiTokenPrincipal], async ([input, observer, db, organizations, apiTokenPrincipal]) => {
    if (!observer) throw Error("Unauthorized");
    {
      const preference = await db.query.userPreferences.findFirst({
        where(table, {
          eq
        }) {
          return eq(table.id, input);
        }
      });
      if (!preference) throw Error("Not found");
      if (preference.userId !== observer.id) throw Error("Unauthorized");
    }
  });
  return plan();
};
const Mutation_moveTask_plan = (_$root, fieldArgs) => {
  const $input = fieldArgs.getRaw("input"),
    $observer = context().get("observer"),
    $accessToken = context().get("accessToken"),
    $authzCache = context().get("authzCache");
  return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
    if (!observer || !accessToken) throw Error("Unauthorized");
    const taskRes = await pgPool.query("SELECT project_id, author_id FROM task WHERE id = $1", [input.taskId]),
      sourceProjectId = taskRes.rows[0]?.project_id;
    if (!sourceProjectId) throw Error("Task not found");
    const isAuthor = taskRes.rows[0]?.author_id === observer.id,
      canWriteTaskIn = async projectId => (await checkPermission(observer.identityProviderId, "project", projectId, "member", accessToken, authzCache)) && (isAuthor || (await checkPermission(observer.identityProviderId, "project", projectId, "editor", accessToken, authzCache))),
      [okSource, okTarget] = await Promise.all([canWriteTaskIn(sourceProjectId), canWriteTaskIn(input.projectId)]);
    if (!okSource || !okTarget) throw Error("Unauthorized");
    return moveTask(pgPool, {
      taskId: input.taskId,
      expectedSourceProjectId: sourceProjectId,
      targetProjectId: input.projectId,
      targetColumnId: input.columnId
    });
  }, !1);
};
const planWrapper89 = (plan, _, fieldArgs) => {
  const $input = fieldArgs.getRaw("input"),
    $db = context().get("db"),
    $before = sideEffect([$input, $db], async ([input, db]) => {
      const taskId = input?.taskId;
      if (!taskId) return null;
      try {
        return (await db.query.tasks.findFirst({
          where(table, {
            eq
          }) {
            return eq(table.id, taskId);
          },
          columns: {
            projectId: !0,
            number: !0
          }
        })) ?? null;
      } catch (error) {
        console.error("[Notifications] Failed to read task before move:", error);
        return null;
      }
    }),
    $result = plan();
  if (!$result) return $result;
  const $observer = context().get("observer"),
    $organizations = context().get("organizations");
  sideEffect([$result, $before, $observer, $organizations, $db], ([result, before, observer, organizations, db]) => {
    const taskId = result?.id;
    if (!taskId || !before) return;
    notifyTaskMoved({
      db,
      actor: observer ? {
        id: observer.id,
        name: observer.name
      } : null,
      organizations,
      taskId,
      fromProjectId: before.projectId,
      previousNumber: before.number
    });
  });
  return $result;
};
export const typeDefs = /* GraphQL */`"""An object with a globally unique \`ID\`."""
interface Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
}

type Assignee implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  userId: UUID!
  taskId: UUID!
  createdAt: Datetime!
  updatedAt: Datetime!
  deletedAt: Datetime

  """Reads a single \`Task\` that is related to this \`Assignee\`."""
  task: Task

  """Reads a single \`User\` that is related to this \`Assignee\`."""
  user: User
}

"""
A universally unique identifier as defined by [RFC 4122](https://tools.ietf.org/html/rfc4122).
"""
scalar UUID

"""
A point in time as described by the [ISO
8601](https://en.wikipedia.org/wiki/ISO_8601) and, if it has a timezone, [RFC
3339](https://datatracker.ietf.org/doc/html/rfc3339) standards. Input values
that do not conform to both ISO 8601 and RFC 3339 may be coerced, which may lead
to unexpected results.
"""
scalar Datetime

type Task implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  content: String!
  description: String!
  priority: String!
  authorId: UUID
  columnId: UUID!
  dueDate: Datetime
  createdAt: Datetime!
  updatedAt: Datetime!
  columnIndex: String!
  projectId: UUID!
  number: Int
  dueHasTime: Boolean!

  """Reads a single \`User\` that is related to this \`Task\`."""
  author: User

  """Reads a single \`Column\` that is related to this \`Task\`."""
  column: Column

  """Reads a single \`Project\` that is related to this \`Task\`."""
  project: Project

  """Reads and enables pagination through a set of \`Assignee\`."""
  assignees(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AssigneeCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AssigneeFilter

    """The method to use when ordering \`Assignee\`."""
    orderBy: [AssigneeOrderBy!] = [PRIMARY_KEY_ASC]
  ): AssigneeConnection!

  """Reads and enables pagination through a set of \`Post\`."""
  posts(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: PostCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: PostFilter

    """The method to use when ordering \`Post\`."""
    orderBy: [PostOrderBy!] = [PRIMARY_KEY_ASC]
  ): PostConnection!

  """Reads and enables pagination through a set of \`TaskLabel\`."""
  taskLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskLabelFilter

    """The method to use when ordering \`TaskLabel\`."""
    orderBy: [TaskLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskLabelConnection!

  """Reads and enables pagination through a set of \`Attachment\`."""
  attachments(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AttachmentCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AttachmentFilter

    """The method to use when ordering \`Attachment\`."""
    orderBy: [AttachmentOrderBy!] = [PRIMARY_KEY_ASC]
  ): AttachmentConnection!
}

type User implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  identityProviderId: UUID!
  name: String!
  avatarUrl: String
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads and enables pagination through a set of \`Assignee\`."""
  assignees(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AssigneeCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AssigneeFilter

    """The method to use when ordering \`Assignee\`."""
    orderBy: [AssigneeOrderBy!] = [PRIMARY_KEY_ASC]
  ): AssigneeConnection!

  """Reads and enables pagination through a set of \`Post\`."""
  authoredPosts(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: PostCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: PostFilter

    """The method to use when ordering \`Post\`."""
    orderBy: [PostOrderBy!] = [PRIMARY_KEY_ASC]
  ): PostConnection!

  """Reads and enables pagination through a set of \`Task\`."""
  authoredTasks(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskFilter

    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskConnection!

  """Reads and enables pagination through a set of \`UserPreference\`."""
  userPreferences(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: UserPreferenceCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: UserPreferenceFilter

    """The method to use when ordering \`UserPreference\`."""
    orderBy: [UserPreferenceOrderBy!] = [PRIMARY_KEY_ASC]
  ): UserPreferenceConnection!

  """Reads and enables pagination through a set of \`Emoji\`."""
  emojis(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: EmojiCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: EmojiFilter

    """The method to use when ordering \`Emoji\`."""
    orderBy: [EmojiOrderBy!] = [PRIMARY_KEY_ASC]
  ): EmojiConnection!

  """Reads and enables pagination through a set of \`Attachment\`."""
  authoredAttachments(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AttachmentCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AttachmentFilter

    """The method to use when ordering \`Attachment\`."""
    orderBy: [AttachmentOrderBy!] = [PRIMARY_KEY_ASC]
  ): AttachmentConnection!

  """
  Reads a single \`NotificationPreference\` that is related to this \`User\`.
  """
  notificationPreference: NotificationPreference
}

"""A connection to a list of \`Assignee\` values."""
type AssigneeConnection {
  """A list of \`Assignee\` objects."""
  nodes: [Assignee!]!

  """
  A list of edges which contains the \`Assignee\` and cursor to aid in pagination.
  """
  edges: [AssigneeEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Assignee\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: AssigneeAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Assignee\` for these aggregates."""
    groupBy: [AssigneeGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: AssigneeHavingInput
  ): [AssigneeAggregates!]
}

"""A \`Assignee\` edge in the connection."""
type AssigneeEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Assignee\` at the end of the edge."""
  node: Assignee!
}

"""A location in a connection that can be used for resuming pagination."""
scalar Cursor

"""Information about pagination in a connection."""
type PageInfo {
  """When paginating forwards, are there more items?"""
  hasNextPage: Boolean!

  """When paginating backwards, are there more items?"""
  hasPreviousPage: Boolean!

  """When paginating backwards, the cursor to continue."""
  startCursor: Cursor

  """When paginating forwards, the cursor to continue."""
  endCursor: Cursor
}

type AssigneeAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: AssigneeDistinctCountAggregates
}

type AssigneeDistinctCountAggregates {
  """Distinct count of userId across the matching connection"""
  userId: BigInt

  """Distinct count of taskId across the matching connection"""
  taskId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of deletedAt across the matching connection"""
  deletedAt: BigInt
}

"""
A signed eight-byte integer. The upper big integer values are greater than the
max value for a JavaScript number. Therefore all big integers will be output as
strings and not numbers.
"""
scalar BigInt

"""Grouping methods for \`Assignee\` for usage during aggregation."""
enum AssigneeGroupBy {
  USER_ID
  TASK_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  DELETED_AT
  DELETED_AT_TRUNCATED_TO_HOUR
  DELETED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`Assignee\` aggregates."""
input AssigneeHavingInput {
  AND: [AssigneeHavingInput!]
  OR: [AssigneeHavingInput!]
  sum: AssigneeHavingSumInput
  distinctCount: AssigneeHavingDistinctCountInput
  min: AssigneeHavingMinInput
  max: AssigneeHavingMaxInput
  average: AssigneeHavingAverageInput
  stddevSample: AssigneeHavingStddevSampleInput
  stddevPopulation: AssigneeHavingStddevPopulationInput
  varianceSample: AssigneeHavingVarianceSampleInput
  variancePopulation: AssigneeHavingVariancePopulationInput
}

input AssigneeHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input HavingDatetimeFilter {
  equalTo: Datetime
  notEqualTo: Datetime
  greaterThan: Datetime
  greaterThanOrEqualTo: Datetime
  lessThan: Datetime
  lessThanOrEqualTo: Datetime
}

input AssigneeHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input AssigneeHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Assignee\` object types. All fields are tested
for equality and combined with a logical ‘and.’
"""
input AssigneeCondition {
  """Checks for equality with the object’s \`userId\` field."""
  userId: UUID

  """Checks for equality with the object’s \`taskId\` field."""
  taskId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`deletedAt\` field."""
  deletedAt: Datetime
  user: ID
}

"""
A filter to be used against \`Assignee\` object types. All fields are combined with a logical ‘and.’
"""
input AssigneeFilter {
  """Filter by the object’s \`userId\` field."""
  userId: UUIDFilter

  """Filter by the object’s \`taskId\` field."""
  taskId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`deletedAt\` field."""
  deletedAt: DatetimeFilter

  """Filter by the object’s \`user\` relation."""
  user: UserFilter

  """Checks for all expressions in this list."""
  and: [AssigneeFilter!]

  """Checks for any expressions in this list."""
  or: [AssigneeFilter!]

  """Negates the expression."""
  not: AssigneeFilter
}

"""
A filter to be used against UUID fields. All fields are combined with a logical ‘and.’
"""
input UUIDFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: UUID

  """Not equal to the specified value."""
  notEqualTo: UUID

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: UUID

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: UUID

  """Included in the specified list."""
  in: [UUID!]

  """Not included in the specified list."""
  notIn: [UUID!]

  """Less than the specified value."""
  lessThan: UUID

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: UUID

  """Greater than the specified value."""
  greaterThan: UUID

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: UUID
}

"""
A filter to be used against Datetime fields. All fields are combined with a logical ‘and.’
"""
input DatetimeFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: Datetime

  """Not equal to the specified value."""
  notEqualTo: Datetime

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: Datetime

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: Datetime

  """Included in the specified list."""
  in: [Datetime!]

  """Not included in the specified list."""
  notIn: [Datetime!]

  """Less than the specified value."""
  lessThan: Datetime

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: Datetime

  """Greater than the specified value."""
  greaterThan: Datetime

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: Datetime
}

"""
A filter to be used against \`User\` object types. All fields are combined with a logical ‘and.’
"""
input UserFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`identityProviderId\` field."""
  identityProviderId: UUIDFilter

  """Filter by the object’s \`name\` field."""
  name: StringFilter

  """Filter by the object’s \`avatarUrl\` field."""
  avatarUrl: StringFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [UserFilter!]

  """Checks for any expressions in this list."""
  or: [UserFilter!]

  """Negates the expression."""
  not: UserFilter
}

"""
A filter to be used against String fields. All fields are combined with a logical ‘and.’
"""
input StringFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: String

  """Not equal to the specified value."""
  notEqualTo: String

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: String

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: String

  """Included in the specified list."""
  in: [String!]

  """Not included in the specified list."""
  notIn: [String!]

  """Less than the specified value."""
  lessThan: String

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: String

  """Greater than the specified value."""
  greaterThan: String

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: String

  """Contains the specified string (case-sensitive)."""
  includes: String

  """Does not contain the specified string (case-sensitive)."""
  notIncludes: String

  """Contains the specified string (case-insensitive)."""
  includesInsensitive: String

  """Does not contain the specified string (case-insensitive)."""
  notIncludesInsensitive: String

  """Starts with the specified string (case-sensitive)."""
  startsWith: String

  """Does not start with the specified string (case-sensitive)."""
  notStartsWith: String

  """Starts with the specified string (case-insensitive)."""
  startsWithInsensitive: String

  """Does not start with the specified string (case-insensitive)."""
  notStartsWithInsensitive: String

  """Ends with the specified string (case-sensitive)."""
  endsWith: String

  """Does not end with the specified string (case-sensitive)."""
  notEndsWith: String

  """Ends with the specified string (case-insensitive)."""
  endsWithInsensitive: String

  """Does not end with the specified string (case-insensitive)."""
  notEndsWithInsensitive: String

  """
  Matches the specified pattern (case-sensitive). An underscore (_) matches any single character; a percent sign (%) matches any sequence of zero or more characters.
  """
  like: String

  """
  Does not match the specified pattern (case-sensitive). An underscore (_) matches any single character; a percent sign (%) matches any sequence of zero or more characters.
  """
  notLike: String

  """
  Matches the specified pattern (case-insensitive). An underscore (_) matches any single character; a percent sign (%) matches any sequence of zero or more characters.
  """
  likeInsensitive: String

  """
  Does not match the specified pattern (case-insensitive). An underscore (_) matches any single character; a percent sign (%) matches any sequence of zero or more characters.
  """
  notLikeInsensitive: String

  """Equal to the specified value (case-insensitive)."""
  equalToInsensitive: String

  """Not equal to the specified value (case-insensitive)."""
  notEqualToInsensitive: String

  """
  Not equal to the specified value, treating null like an ordinary value (case-insensitive).
  """
  distinctFromInsensitive: String

  """
  Equal to the specified value, treating null like an ordinary value (case-insensitive).
  """
  notDistinctFromInsensitive: String

  """Included in the specified list (case-insensitive)."""
  inInsensitive: [String!]

  """Not included in the specified list (case-insensitive)."""
  notInInsensitive: [String!]

  """Less than the specified value (case-insensitive)."""
  lessThanInsensitive: String

  """Less than or equal to the specified value (case-insensitive)."""
  lessThanOrEqualToInsensitive: String

  """Greater than the specified value (case-insensitive)."""
  greaterThanInsensitive: String

  """Greater than or equal to the specified value (case-insensitive)."""
  greaterThanOrEqualToInsensitive: String
}

"""Methods to use when ordering \`Assignee\`."""
enum AssigneeOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  USER_ID_ASC
  USER_ID_DESC
  TASK_ID_ASC
  TASK_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  DELETED_AT_ASC
  DELETED_AT_DESC
}

"""A connection to a list of \`Post\` values."""
type PostConnection {
  """A list of \`Post\` objects."""
  nodes: [Post!]!

  """
  A list of edges which contains the \`Post\` and cursor to aid in pagination.
  """
  edges: [PostEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Post\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: PostAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Post\` for these aggregates."""
    groupBy: [PostGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: PostHavingInput
  ): [PostAggregates!]
}

type Post implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  title: String
  description: String
  authorId: UUID
  taskId: UUID!
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads a single \`User\` that is related to this \`Post\`."""
  author: User

  """Reads a single \`Task\` that is related to this \`Post\`."""
  task: Task

  """Reads and enables pagination through a set of \`Emoji\`."""
  emojis(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: EmojiCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: EmojiFilter

    """The method to use when ordering \`Emoji\`."""
    orderBy: [EmojiOrderBy!] = [PRIMARY_KEY_ASC]
  ): EmojiConnection!

  """Reads and enables pagination through a set of \`Attachment\`."""
  attachments(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AttachmentCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AttachmentFilter

    """The method to use when ordering \`Attachment\`."""
    orderBy: [AttachmentOrderBy!] = [PRIMARY_KEY_ASC]
  ): AttachmentConnection!
}

"""A connection to a list of \`Emoji\` values."""
type EmojiConnection {
  """A list of \`Emoji\` objects."""
  nodes: [Emoji!]!

  """
  A list of edges which contains the \`Emoji\` and cursor to aid in pagination.
  """
  edges: [EmojiEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Emoji\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: EmojiAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Emoji\` for these aggregates."""
    groupBy: [EmojiGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: EmojiHavingInput
  ): [EmojiAggregates!]
}

type Emoji implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  emoji: String
  postId: UUID!
  userId: UUID!
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads a single \`Post\` that is related to this \`Emoji\`."""
  post: Post

  """Reads a single \`User\` that is related to this \`Emoji\`."""
  user: User
}

"""A \`Emoji\` edge in the connection."""
type EmojiEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Emoji\` at the end of the edge."""
  node: Emoji!
}

type EmojiAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: EmojiDistinctCountAggregates
}

type EmojiDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of emoji across the matching connection"""
  emoji: BigInt

  """Distinct count of postId across the matching connection"""
  postId: BigInt

  """Distinct count of userId across the matching connection"""
  userId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

"""Grouping methods for \`Emoji\` for usage during aggregation."""
enum EmojiGroupBy {
  EMOJI
  POST_ID
  USER_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`Emoji\` aggregates."""
input EmojiHavingInput {
  AND: [EmojiHavingInput!]
  OR: [EmojiHavingInput!]
  sum: EmojiHavingSumInput
  distinctCount: EmojiHavingDistinctCountInput
  min: EmojiHavingMinInput
  max: EmojiHavingMaxInput
  average: EmojiHavingAverageInput
  stddevSample: EmojiHavingStddevSampleInput
  stddevPopulation: EmojiHavingStddevPopulationInput
  varianceSample: EmojiHavingVarianceSampleInput
  variancePopulation: EmojiHavingVariancePopulationInput
}

input EmojiHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input EmojiHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Emoji\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input EmojiCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`emoji\` field."""
  emoji: String

  """Checks for equality with the object’s \`postId\` field."""
  postId: UUID

  """Checks for equality with the object’s \`userId\` field."""
  userId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""
A filter to be used against \`Emoji\` object types. All fields are combined with a logical ‘and.’
"""
input EmojiFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`emoji\` field."""
  emoji: StringFilter

  """Filter by the object’s \`postId\` field."""
  postId: UUIDFilter

  """Filter by the object’s \`userId\` field."""
  userId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [EmojiFilter!]

  """Checks for any expressions in this list."""
  or: [EmojiFilter!]

  """Negates the expression."""
  not: EmojiFilter
}

"""Methods to use when ordering \`Emoji\`."""
enum EmojiOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  EMOJI_ASC
  EMOJI_DESC
  POST_ID_ASC
  POST_ID_DESC
  USER_ID_ASC
  USER_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A connection to a list of \`Attachment\` values."""
type AttachmentConnection {
  """A list of \`Attachment\` objects."""
  nodes: [Attachment!]!

  """
  A list of edges which contains the \`Attachment\` and cursor to aid in pagination.
  """
  edges: [AttachmentEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Attachment\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: AttachmentAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Attachment\` for these aggregates."""
    groupBy: [AttachmentGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: AttachmentHavingInput
  ): [AttachmentAggregates!]
}

type Attachment implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  taskId: UUID!
  postId: UUID
  authorId: UUID
  organizationId: String!
  filename: String!
  mimeType: String!
  fileSize: Int!
  kind: String!
  storageKey: String!
  url: String!
  width: Int
  height: Int
  metadata: JSON
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads a single \`User\` that is related to this \`Attachment\`."""
  author: User

  """Reads a single \`Post\` that is related to this \`Attachment\`."""
  post: Post

  """Reads a single \`Task\` that is related to this \`Attachment\`."""
  task: Task
}

"""
Represents JSON values as specified by [ECMA-404](http://www.ecma-international.org/publications/files/ECMA-ST/ECMA-404.pdf).
"""
scalar JSON

"""A \`Attachment\` edge in the connection."""
type AttachmentEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Attachment\` at the end of the edge."""
  node: Attachment!
}

type AttachmentAggregates {
  keys: [String]

  """
  Sum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  sum: AttachmentSumAggregates

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: AttachmentDistinctCountAggregates

  """
  Minimum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  min: AttachmentMinAggregates

  """
  Maximum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  max: AttachmentMaxAggregates

  """
  Mean average aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  average: AttachmentAverageAggregates

  """
  Sample standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevSample: AttachmentStddevSampleAggregates

  """
  Population standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevPopulation: AttachmentStddevPopulationAggregates

  """
  Sample variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  varianceSample: AttachmentVarianceSampleAggregates

  """
  Population variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  variancePopulation: AttachmentVariancePopulationAggregates
}

type AttachmentSumAggregates {
  """Sum of fileSize across the matching connection"""
  fileSize: BigInt!

  """Sum of width across the matching connection"""
  width: BigInt!

  """Sum of height across the matching connection"""
  height: BigInt!
}

type AttachmentDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of taskId across the matching connection"""
  taskId: BigInt

  """Distinct count of postId across the matching connection"""
  postId: BigInt

  """Distinct count of authorId across the matching connection"""
  authorId: BigInt

  """Distinct count of organizationId across the matching connection"""
  organizationId: BigInt

  """Distinct count of filename across the matching connection"""
  filename: BigInt

  """Distinct count of mimeType across the matching connection"""
  mimeType: BigInt

  """Distinct count of fileSize across the matching connection"""
  fileSize: BigInt

  """Distinct count of kind across the matching connection"""
  kind: BigInt

  """Distinct count of storageKey across the matching connection"""
  storageKey: BigInt

  """Distinct count of url across the matching connection"""
  url: BigInt

  """Distinct count of width across the matching connection"""
  width: BigInt

  """Distinct count of height across the matching connection"""
  height: BigInt

  """Distinct count of metadata across the matching connection"""
  metadata: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

type AttachmentMinAggregates {
  """Minimum of fileSize across the matching connection"""
  fileSize: Int

  """Minimum of width across the matching connection"""
  width: Int

  """Minimum of height across the matching connection"""
  height: Int
}

type AttachmentMaxAggregates {
  """Maximum of fileSize across the matching connection"""
  fileSize: Int

  """Maximum of width across the matching connection"""
  width: Int

  """Maximum of height across the matching connection"""
  height: Int
}

type AttachmentAverageAggregates {
  """Mean average of fileSize across the matching connection"""
  fileSize: BigFloat

  """Mean average of width across the matching connection"""
  width: BigFloat

  """Mean average of height across the matching connection"""
  height: BigFloat
}

"""
A floating point number that requires more precision than IEEE 754 binary 64
"""
scalar BigFloat

type AttachmentStddevSampleAggregates {
  """Sample standard deviation of fileSize across the matching connection"""
  fileSize: BigFloat

  """Sample standard deviation of width across the matching connection"""
  width: BigFloat

  """Sample standard deviation of height across the matching connection"""
  height: BigFloat
}

type AttachmentStddevPopulationAggregates {
  """
  Population standard deviation of fileSize across the matching connection
  """
  fileSize: BigFloat

  """Population standard deviation of width across the matching connection"""
  width: BigFloat

  """Population standard deviation of height across the matching connection"""
  height: BigFloat
}

type AttachmentVarianceSampleAggregates {
  """Sample variance of fileSize across the matching connection"""
  fileSize: BigFloat

  """Sample variance of width across the matching connection"""
  width: BigFloat

  """Sample variance of height across the matching connection"""
  height: BigFloat
}

type AttachmentVariancePopulationAggregates {
  """Population variance of fileSize across the matching connection"""
  fileSize: BigFloat

  """Population variance of width across the matching connection"""
  width: BigFloat

  """Population variance of height across the matching connection"""
  height: BigFloat
}

"""Grouping methods for \`Attachment\` for usage during aggregation."""
enum AttachmentGroupBy {
  TASK_ID
  POST_ID
  AUTHOR_ID
  ORGANIZATION_ID
  FILENAME
  MIME_TYPE
  FILE_SIZE
  KIND
  STORAGE_KEY
  URL
  WIDTH
  HEIGHT
  METADATA
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`Attachment\` aggregates."""
input AttachmentHavingInput {
  AND: [AttachmentHavingInput!]
  OR: [AttachmentHavingInput!]
  sum: AttachmentHavingSumInput
  distinctCount: AttachmentHavingDistinctCountInput
  min: AttachmentHavingMinInput
  max: AttachmentHavingMaxInput
  average: AttachmentHavingAverageInput
  stddevSample: AttachmentHavingStddevSampleInput
  stddevPopulation: AttachmentHavingStddevPopulationInput
  varianceSample: AttachmentHavingVarianceSampleInput
  variancePopulation: AttachmentHavingVariancePopulationInput
}

input AttachmentHavingSumInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input HavingIntFilter {
  equalTo: Int
  notEqualTo: Int
  greaterThan: Int
  greaterThanOrEqualTo: Int
  lessThan: Int
  lessThanOrEqualTo: Int
}

input AttachmentHavingDistinctCountInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingMinInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingMaxInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingAverageInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingStddevSampleInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingStddevPopulationInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingVarianceSampleInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input AttachmentHavingVariancePopulationInput {
  fileSize: HavingIntFilter
  width: HavingIntFilter
  height: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Attachment\` object types. All fields are tested
for equality and combined with a logical ‘and.’
"""
input AttachmentCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`taskId\` field."""
  taskId: UUID

  """Checks for equality with the object’s \`postId\` field."""
  postId: UUID

  """Checks for equality with the object’s \`authorId\` field."""
  authorId: UUID

  """Checks for equality with the object’s \`organizationId\` field."""
  organizationId: String

  """Checks for equality with the object’s \`filename\` field."""
  filename: String

  """Checks for equality with the object’s \`mimeType\` field."""
  mimeType: String

  """Checks for equality with the object’s \`fileSize\` field."""
  fileSize: Int

  """Checks for equality with the object’s \`kind\` field."""
  kind: String

  """Checks for equality with the object’s \`storageKey\` field."""
  storageKey: String

  """Checks for equality with the object’s \`url\` field."""
  url: String

  """Checks for equality with the object’s \`width\` field."""
  width: Int

  """Checks for equality with the object’s \`height\` field."""
  height: Int

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""
A filter to be used against \`Attachment\` object types. All fields are combined with a logical ‘and.’
"""
input AttachmentFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`taskId\` field."""
  taskId: UUIDFilter

  """Filter by the object’s \`postId\` field."""
  postId: UUIDFilter

  """Filter by the object’s \`authorId\` field."""
  authorId: UUIDFilter

  """Filter by the object’s \`organizationId\` field."""
  organizationId: StringFilter

  """Filter by the object’s \`filename\` field."""
  filename: StringFilter

  """Filter by the object’s \`mimeType\` field."""
  mimeType: StringFilter

  """Filter by the object’s \`fileSize\` field."""
  fileSize: IntFilter

  """Filter by the object’s \`kind\` field."""
  kind: StringFilter

  """Filter by the object’s \`storageKey\` field."""
  storageKey: StringFilter

  """Filter by the object’s \`url\` field."""
  url: StringFilter

  """Filter by the object’s \`width\` field."""
  width: IntFilter

  """Filter by the object’s \`height\` field."""
  height: IntFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [AttachmentFilter!]

  """Checks for any expressions in this list."""
  or: [AttachmentFilter!]

  """Negates the expression."""
  not: AttachmentFilter
}

"""
A filter to be used against Int fields. All fields are combined with a logical ‘and.’
"""
input IntFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: Int

  """Not equal to the specified value."""
  notEqualTo: Int

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: Int

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: Int

  """Included in the specified list."""
  in: [Int!]

  """Not included in the specified list."""
  notIn: [Int!]

  """Less than the specified value."""
  lessThan: Int

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: Int

  """Greater than the specified value."""
  greaterThan: Int

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: Int
}

"""Methods to use when ordering \`Attachment\`."""
enum AttachmentOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  TASK_ID_ASC
  TASK_ID_DESC
  POST_ID_ASC
  POST_ID_DESC
  AUTHOR_ID_ASC
  AUTHOR_ID_DESC
  ORGANIZATION_ID_ASC
  ORGANIZATION_ID_DESC
  FILENAME_ASC
  FILENAME_DESC
  MIME_TYPE_ASC
  MIME_TYPE_DESC
  FILE_SIZE_ASC
  FILE_SIZE_DESC
  KIND_ASC
  KIND_DESC
  STORAGE_KEY_ASC
  STORAGE_KEY_DESC
  URL_ASC
  URL_DESC
  WIDTH_ASC
  WIDTH_DESC
  HEIGHT_ASC
  HEIGHT_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A \`Post\` edge in the connection."""
type PostEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Post\` at the end of the edge."""
  node: Post!
}

type PostAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: PostDistinctCountAggregates
}

type PostDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of title across the matching connection"""
  title: BigInt

  """Distinct count of description across the matching connection"""
  description: BigInt

  """Distinct count of authorId across the matching connection"""
  authorId: BigInt

  """Distinct count of taskId across the matching connection"""
  taskId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

"""Grouping methods for \`Post\` for usage during aggregation."""
enum PostGroupBy {
  TITLE
  DESCRIPTION
  AUTHOR_ID
  TASK_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`Post\` aggregates."""
input PostHavingInput {
  AND: [PostHavingInput!]
  OR: [PostHavingInput!]
  sum: PostHavingSumInput
  distinctCount: PostHavingDistinctCountInput
  min: PostHavingMinInput
  max: PostHavingMaxInput
  average: PostHavingAverageInput
  stddevSample: PostHavingStddevSampleInput
  stddevPopulation: PostHavingStddevPopulationInput
  varianceSample: PostHavingVarianceSampleInput
  variancePopulation: PostHavingVariancePopulationInput
}

input PostHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input PostHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Post\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input PostCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`title\` field."""
  title: String

  """Checks for equality with the object’s \`description\` field."""
  description: String

  """Checks for equality with the object’s \`authorId\` field."""
  authorId: UUID

  """Checks for equality with the object’s \`taskId\` field."""
  taskId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""
A filter to be used against \`Post\` object types. All fields are combined with a logical ‘and.’
"""
input PostFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`title\` field."""
  title: StringFilter

  """Filter by the object’s \`description\` field."""
  description: StringFilter

  """Filter by the object’s \`authorId\` field."""
  authorId: UUIDFilter

  """Filter by the object’s \`taskId\` field."""
  taskId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [PostFilter!]

  """Checks for any expressions in this list."""
  or: [PostFilter!]

  """Negates the expression."""
  not: PostFilter
}

"""Methods to use when ordering \`Post\`."""
enum PostOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  TITLE_ASC
  TITLE_DESC
  DESCRIPTION_ASC
  DESCRIPTION_DESC
  AUTHOR_ID_ASC
  AUTHOR_ID_DESC
  TASK_ID_ASC
  TASK_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A connection to a list of \`Task\` values."""
type TaskConnection {
  """A list of \`Task\` objects."""
  nodes: [Task!]!

  """
  A list of edges which contains the \`Task\` and cursor to aid in pagination.
  """
  edges: [TaskEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Task\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: TaskAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Task\` for these aggregates."""
    groupBy: [TaskGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: TaskHavingInput
  ): [TaskAggregates!]
}

"""A \`Task\` edge in the connection."""
type TaskEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Task\` at the end of the edge."""
  node: Task!
}

type TaskAggregates {
  keys: [String]

  """
  Sum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  sum: TaskSumAggregates

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: TaskDistinctCountAggregates

  """
  Minimum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  min: TaskMinAggregates

  """
  Maximum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  max: TaskMaxAggregates

  """
  Mean average aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  average: TaskAverageAggregates

  """
  Sample standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevSample: TaskStddevSampleAggregates

  """
  Population standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevPopulation: TaskStddevPopulationAggregates

  """
  Sample variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  varianceSample: TaskVarianceSampleAggregates

  """
  Population variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  variancePopulation: TaskVariancePopulationAggregates
}

type TaskSumAggregates {
  """Sum of number across the matching connection"""
  number: BigInt!
}

type TaskDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of content across the matching connection"""
  content: BigInt

  """Distinct count of description across the matching connection"""
  description: BigInt

  """Distinct count of priority across the matching connection"""
  priority: BigInt

  """Distinct count of authorId across the matching connection"""
  authorId: BigInt

  """Distinct count of columnId across the matching connection"""
  columnId: BigInt

  """Distinct count of dueDate across the matching connection"""
  dueDate: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of columnIndex across the matching connection"""
  columnIndex: BigInt

  """Distinct count of projectId across the matching connection"""
  projectId: BigInt

  """Distinct count of number across the matching connection"""
  number: BigInt

  """Distinct count of dueHasTime across the matching connection"""
  dueHasTime: BigInt
}

type TaskMinAggregates {
  """Minimum of number across the matching connection"""
  number: Int
}

type TaskMaxAggregates {
  """Maximum of number across the matching connection"""
  number: Int
}

type TaskAverageAggregates {
  """Mean average of number across the matching connection"""
  number: BigFloat
}

type TaskStddevSampleAggregates {
  """Sample standard deviation of number across the matching connection"""
  number: BigFloat
}

type TaskStddevPopulationAggregates {
  """Population standard deviation of number across the matching connection"""
  number: BigFloat
}

type TaskVarianceSampleAggregates {
  """Sample variance of number across the matching connection"""
  number: BigFloat
}

type TaskVariancePopulationAggregates {
  """Population variance of number across the matching connection"""
  number: BigFloat
}

"""Grouping methods for \`Task\` for usage during aggregation."""
enum TaskGroupBy {
  CONTENT
  DESCRIPTION
  PRIORITY
  AUTHOR_ID
  COLUMN_ID
  DUE_DATE
  DUE_DATE_TRUNCATED_TO_HOUR
  DUE_DATE_TRUNCATED_TO_DAY
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  COLUMN_INDEX
  PROJECT_ID
  NUMBER
  DUE_HAS_TIME
}

"""Conditions for \`Task\` aggregates."""
input TaskHavingInput {
  AND: [TaskHavingInput!]
  OR: [TaskHavingInput!]
  sum: TaskHavingSumInput
  distinctCount: TaskHavingDistinctCountInput
  min: TaskHavingMinInput
  max: TaskHavingMaxInput
  average: TaskHavingAverageInput
  stddevSample: TaskHavingStddevSampleInput
  stddevPopulation: TaskHavingStddevPopulationInput
  varianceSample: TaskHavingVarianceSampleInput
  variancePopulation: TaskHavingVariancePopulationInput
}

input TaskHavingSumInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingDistinctCountInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingMinInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingMaxInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingAverageInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingStddevSampleInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingStddevPopulationInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingVarianceSampleInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

input TaskHavingVariancePopulationInput {
  dueDate: HavingDatetimeFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  number: HavingIntFilter
}

"""
A condition to be used against \`Task\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input TaskCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`content\` field."""
  content: String

  """Checks for equality with the object’s \`description\` field."""
  description: String

  """Checks for equality with the object’s \`priority\` field."""
  priority: String

  """Checks for equality with the object’s \`authorId\` field."""
  authorId: UUID

  """Checks for equality with the object’s \`columnId\` field."""
  columnId: UUID

  """Checks for equality with the object’s \`dueDate\` field."""
  dueDate: Datetime

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`columnIndex\` field."""
  columnIndex: String

  """Checks for equality with the object’s \`projectId\` field."""
  projectId: UUID

  """Checks for equality with the object’s \`number\` field."""
  number: Int

  """Checks for equality with the object’s \`dueHasTime\` field."""
  dueHasTime: Boolean
  project: ID
}

"""
A filter to be used against \`Task\` object types. All fields are combined with a logical ‘and.’
"""
input TaskFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`content\` field."""
  content: StringFilter

  """Filter by the object’s \`description\` field."""
  description: StringFilter

  """Filter by the object’s \`priority\` field."""
  priority: StringFilter

  """Filter by the object’s \`authorId\` field."""
  authorId: UUIDFilter

  """Filter by the object’s \`columnId\` field."""
  columnId: UUIDFilter

  """Filter by the object’s \`dueDate\` field."""
  dueDate: DatetimeFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`columnIndex\` field."""
  columnIndex: StringFilter

  """Filter by the object’s \`projectId\` field."""
  projectId: UUIDFilter

  """Filter by the object’s \`number\` field."""
  number: IntFilter

  """Filter by the object’s \`dueHasTime\` field."""
  dueHasTime: BooleanFilter

  """Filter by the object’s \`assignees\` relation."""
  assignees: TaskToManyAssigneeFilter

  """Some related \`assignees\` exist."""
  assigneesExist: Boolean

  """Filter by the object’s \`taskLabels\` relation."""
  taskLabels: TaskToManyTaskLabelFilter

  """Some related \`taskLabels\` exist."""
  taskLabelsExist: Boolean

  """Filter by the object’s \`project\` relation."""
  project: ProjectFilter

  """Checks for all expressions in this list."""
  and: [TaskFilter!]

  """Checks for any expressions in this list."""
  or: [TaskFilter!]

  """Negates the expression."""
  not: TaskFilter
}

"""
A filter to be used against Boolean fields. All fields are combined with a logical ‘and.’
"""
input BooleanFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: Boolean

  """Not equal to the specified value."""
  notEqualTo: Boolean

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: Boolean

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: Boolean

  """Included in the specified list."""
  in: [Boolean!]

  """Not included in the specified list."""
  notIn: [Boolean!]

  """Less than the specified value."""
  lessThan: Boolean

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: Boolean

  """Greater than the specified value."""
  greaterThan: Boolean

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: Boolean
}

"""
A filter to be used against many \`Assignee\` object types. All fields are combined with a logical ‘and.’
"""
input TaskToManyAssigneeFilter {
  """
  Every related \`Assignee\` matches the filter criteria. All fields are combined with a logical ‘and.’
  """
  every: AssigneeFilter

  """
  Some related \`Assignee\` matches the filter criteria. All fields are combined with a logical ‘and.’
  """
  some: AssigneeFilter

  """
  No related \`Assignee\` matches the filter criteria. All fields are combined with a logical ‘and.’
  """
  none: AssigneeFilter

  """Aggregates across related \`Assignee\` match the filter criteria."""
  aggregates: AssigneeAggregatesFilter
}

"""A filter to be used against aggregates of \`Assignee\` object types."""
input AssigneeAggregatesFilter {
  """
  A filter that must pass for the relevant \`Assignee\` object to be included within the aggregate.
  """
  filter: AssigneeFilter

  """Distinct count aggregate over matching \`Assignee\` objects."""
  distinctCount: AssigneeDistinctCountAggregateFilter
}

input AssigneeDistinctCountAggregateFilter {
  userId: BigIntFilter
  taskId: BigIntFilter
  createdAt: BigIntFilter
  updatedAt: BigIntFilter
  deletedAt: BigIntFilter
}

"""
A filter to be used against BigInt fields. All fields are combined with a logical ‘and.’
"""
input BigIntFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: BigInt

  """Not equal to the specified value."""
  notEqualTo: BigInt

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: BigInt

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: BigInt

  """Included in the specified list."""
  in: [BigInt!]

  """Not included in the specified list."""
  notIn: [BigInt!]

  """Less than the specified value."""
  lessThan: BigInt

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: BigInt

  """Greater than the specified value."""
  greaterThan: BigInt

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: BigInt
}

"""
A filter to be used against many \`TaskLabel\` object types. All fields are combined with a logical ‘and.’
"""
input TaskToManyTaskLabelFilter {
  """
  Every related \`TaskLabel\` matches the filter criteria. All fields are combined with a logical ‘and.’
  """
  every: TaskLabelFilter

  """
  Some related \`TaskLabel\` matches the filter criteria. All fields are combined with a logical ‘and.’
  """
  some: TaskLabelFilter

  """
  No related \`TaskLabel\` matches the filter criteria. All fields are combined with a logical ‘and.’
  """
  none: TaskLabelFilter

  """Aggregates across related \`TaskLabel\` match the filter criteria."""
  aggregates: TaskLabelAggregatesFilter
}

"""
A filter to be used against \`TaskLabel\` object types. All fields are combined with a logical ‘and.’
"""
input TaskLabelFilter {
  """Filter by the object’s \`taskId\` field."""
  taskId: UUIDFilter

  """Filter by the object’s \`labelId\` field."""
  labelId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [TaskLabelFilter!]

  """Checks for any expressions in this list."""
  or: [TaskLabelFilter!]

  """Negates the expression."""
  not: TaskLabelFilter
}

"""A filter to be used against aggregates of \`TaskLabel\` object types."""
input TaskLabelAggregatesFilter {
  """
  A filter that must pass for the relevant \`TaskLabel\` object to be included within the aggregate.
  """
  filter: TaskLabelFilter

  """Distinct count aggregate over matching \`TaskLabel\` objects."""
  distinctCount: TaskLabelDistinctCountAggregateFilter
}

input TaskLabelDistinctCountAggregateFilter {
  taskId: BigIntFilter
  labelId: BigIntFilter
  createdAt: BigIntFilter
  updatedAt: BigIntFilter
}

"""
A filter to be used against \`Project\` object types. All fields are combined with a logical ‘and.’
"""
input ProjectFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`name\` field."""
  name: StringFilter

  """Filter by the object’s \`description\` field."""
  description: StringFilter

  """Filter by the object’s \`prefix\` field."""
  prefix: StringFilter

  """Filter by the object’s \`organizationId\` field."""
  organizationId: StringFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`projectColumnId\` field."""
  projectColumnId: UUIDFilter

  """Filter by the object’s \`slug\` field."""
  slug: StringFilter

  """Filter by the object’s \`columnIndex\` field."""
  columnIndex: StringFilter

  """Filter by the object’s \`isPublic\` field."""
  isPublic: BooleanFilter

  """Filter by the object’s \`nextTaskNumber\` field."""
  nextTaskNumber: IntFilter

  """Filter by the object’s \`color\` field."""
  color: StringFilter

  """Filter by the object’s \`image\` field."""
  image: StringFilter

  """Filter by the object’s \`imageLqip\` field."""
  imageLqip: StringFilter

  """Checks for all expressions in this list."""
  and: [ProjectFilter!]

  """Checks for any expressions in this list."""
  or: [ProjectFilter!]

  """Negates the expression."""
  not: ProjectFilter
}

"""Methods to use when ordering \`Task\`."""
enum TaskOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  CONTENT_ASC
  CONTENT_DESC
  DESCRIPTION_ASC
  DESCRIPTION_DESC
  PRIORITY_ASC
  PRIORITY_DESC
  AUTHOR_ID_ASC
  AUTHOR_ID_DESC
  COLUMN_ID_ASC
  COLUMN_ID_DESC
  DUE_DATE_ASC
  DUE_DATE_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  COLUMN_INDEX_ASC
  COLUMN_INDEX_DESC
  PROJECT_ID_ASC
  PROJECT_ID_DESC
  NUMBER_ASC
  NUMBER_DESC
  DUE_HAS_TIME_ASC
  DUE_HAS_TIME_DESC
}

"""A connection to a list of \`UserPreference\` values."""
type UserPreferenceConnection {
  """A list of \`UserPreference\` objects."""
  nodes: [UserPreference!]!

  """
  A list of edges which contains the \`UserPreference\` and cursor to aid in pagination.
  """
  edges: [UserPreferenceEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`UserPreference\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: UserPreferenceAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`UserPreference\` for these aggregates."""
    groupBy: [UserPreferenceGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: UserPreferenceHavingInput
  ): [UserPreferenceAggregates!]
}

type UserPreference implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  userId: UUID!
  projectId: UUID!
  hiddenColumnIds: [String]!
  createdAt: Datetime!
  updatedAt: Datetime!
  viewMode: String!
  pinOrder: Int

  """Reads a single \`Project\` that is related to this \`UserPreference\`."""
  project: Project

  """Reads a single \`User\` that is related to this \`UserPreference\`."""
  user: User
}

type Project implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  name: String!
  description: String
  prefix: String
  organizationId: String!
  createdAt: Datetime!
  updatedAt: Datetime!
  projectColumnId: UUID!
  slug: String!
  columnIndex: String!
  isPublic: Boolean!
  nextTaskNumber: Int!
  color: String
  image: String
  background: JSON
  imageLqip: String

  """Reads a single \`ProjectColumn\` that is related to this \`Project\`."""
  projectColumn: ProjectColumn

  """Reads and enables pagination through a set of \`Column\`."""
  columns(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ColumnCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ColumnFilter

    """The method to use when ordering \`Column\`."""
    orderBy: [ColumnOrderBy!] = [PRIMARY_KEY_ASC]
  ): ColumnConnection!

  """Reads and enables pagination through a set of \`Task\`."""
  tasks(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskFilter

    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskConnection!

  """Reads and enables pagination through a set of \`Label\`."""
  labels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: LabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: LabelFilter

    """The method to use when ordering \`Label\`."""
    orderBy: [LabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): LabelConnection!

  """Reads and enables pagination through a set of \`UserPreference\`."""
  userPreferences(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: UserPreferenceCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: UserPreferenceFilter

    """The method to use when ordering \`UserPreference\`."""
    orderBy: [UserPreferenceOrderBy!] = [PRIMARY_KEY_ASC]
  ): UserPreferenceConnection!

  """Reads and enables pagination through a set of \`ProjectProjectLabel\`."""
  projectProjectLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectProjectLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectProjectLabelFilter

    """The method to use when ordering \`ProjectProjectLabel\`."""
    orderBy: [ProjectProjectLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectProjectLabelConnection!

  """Reads and enables pagination through a set of \`ProjectLink\`."""
  projectLinks(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectLinkCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectLinkFilter

    """The method to use when ordering \`ProjectLink\`."""
    orderBy: [ProjectLinkOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectLinkConnection!
}

type ProjectColumn implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  icon: String
  title: String!
  organizationId: String!
  index: String!
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads and enables pagination through a set of \`Project\`."""
  projects(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectFilter

    """The method to use when ordering \`Project\`."""
    orderBy: [ProjectOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectConnection!
}

"""A connection to a list of \`Project\` values."""
type ProjectConnection {
  """A list of \`Project\` objects."""
  nodes: [Project!]!

  """
  A list of edges which contains the \`Project\` and cursor to aid in pagination.
  """
  edges: [ProjectEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Project\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: ProjectAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Project\` for these aggregates."""
    groupBy: [ProjectGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: ProjectHavingInput
  ): [ProjectAggregates!]
}

"""A \`Project\` edge in the connection."""
type ProjectEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Project\` at the end of the edge."""
  node: Project!
}

type ProjectAggregates {
  keys: [String]

  """
  Sum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  sum: ProjectSumAggregates

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: ProjectDistinctCountAggregates

  """
  Minimum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  min: ProjectMinAggregates

  """
  Maximum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  max: ProjectMaxAggregates

  """
  Mean average aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  average: ProjectAverageAggregates

  """
  Sample standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevSample: ProjectStddevSampleAggregates

  """
  Population standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevPopulation: ProjectStddevPopulationAggregates

  """
  Sample variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  varianceSample: ProjectVarianceSampleAggregates

  """
  Population variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  variancePopulation: ProjectVariancePopulationAggregates
}

type ProjectSumAggregates {
  """Sum of nextTaskNumber across the matching connection"""
  nextTaskNumber: BigInt!
}

type ProjectDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of name across the matching connection"""
  name: BigInt

  """Distinct count of description across the matching connection"""
  description: BigInt

  """Distinct count of prefix across the matching connection"""
  prefix: BigInt

  """Distinct count of organizationId across the matching connection"""
  organizationId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of projectColumnId across the matching connection"""
  projectColumnId: BigInt

  """Distinct count of slug across the matching connection"""
  slug: BigInt

  """Distinct count of columnIndex across the matching connection"""
  columnIndex: BigInt

  """Distinct count of isPublic across the matching connection"""
  isPublic: BigInt

  """Distinct count of nextTaskNumber across the matching connection"""
  nextTaskNumber: BigInt

  """Distinct count of color across the matching connection"""
  color: BigInt

  """Distinct count of image across the matching connection"""
  image: BigInt

  """Distinct count of background across the matching connection"""
  background: BigInt

  """Distinct count of imageLqip across the matching connection"""
  imageLqip: BigInt
}

type ProjectMinAggregates {
  """Minimum of nextTaskNumber across the matching connection"""
  nextTaskNumber: Int
}

type ProjectMaxAggregates {
  """Maximum of nextTaskNumber across the matching connection"""
  nextTaskNumber: Int
}

type ProjectAverageAggregates {
  """Mean average of nextTaskNumber across the matching connection"""
  nextTaskNumber: BigFloat
}

type ProjectStddevSampleAggregates {
  """
  Sample standard deviation of nextTaskNumber across the matching connection
  """
  nextTaskNumber: BigFloat
}

type ProjectStddevPopulationAggregates {
  """
  Population standard deviation of nextTaskNumber across the matching connection
  """
  nextTaskNumber: BigFloat
}

type ProjectVarianceSampleAggregates {
  """Sample variance of nextTaskNumber across the matching connection"""
  nextTaskNumber: BigFloat
}

type ProjectVariancePopulationAggregates {
  """Population variance of nextTaskNumber across the matching connection"""
  nextTaskNumber: BigFloat
}

"""Grouping methods for \`Project\` for usage during aggregation."""
enum ProjectGroupBy {
  NAME
  DESCRIPTION
  PREFIX
  ORGANIZATION_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  PROJECT_COLUMN_ID
  SLUG
  COLUMN_INDEX
  IS_PUBLIC
  NEXT_TASK_NUMBER
  COLOR
  IMAGE
  BACKGROUND
  IMAGE_LQIP
}

"""Conditions for \`Project\` aggregates."""
input ProjectHavingInput {
  AND: [ProjectHavingInput!]
  OR: [ProjectHavingInput!]
  sum: ProjectHavingSumInput
  distinctCount: ProjectHavingDistinctCountInput
  min: ProjectHavingMinInput
  max: ProjectHavingMaxInput
  average: ProjectHavingAverageInput
  stddevSample: ProjectHavingStddevSampleInput
  stddevPopulation: ProjectHavingStddevPopulationInput
  varianceSample: ProjectHavingVarianceSampleInput
  variancePopulation: ProjectHavingVariancePopulationInput
}

input ProjectHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

input ProjectHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  nextTaskNumber: HavingIntFilter
}

"""
A condition to be used against \`Project\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input ProjectCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`name\` field."""
  name: String

  """Checks for equality with the object’s \`description\` field."""
  description: String

  """Checks for equality with the object’s \`prefix\` field."""
  prefix: String

  """Checks for equality with the object’s \`organizationId\` field."""
  organizationId: String

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`projectColumnId\` field."""
  projectColumnId: UUID

  """Checks for equality with the object’s \`slug\` field."""
  slug: String

  """Checks for equality with the object’s \`columnIndex\` field."""
  columnIndex: String

  """Checks for equality with the object’s \`isPublic\` field."""
  isPublic: Boolean

  """Checks for equality with the object’s \`nextTaskNumber\` field."""
  nextTaskNumber: Int

  """Checks for equality with the object’s \`color\` field."""
  color: String

  """Checks for equality with the object’s \`image\` field."""
  image: String

  """Checks for equality with the object’s \`imageLqip\` field."""
  imageLqip: String
}

"""Methods to use when ordering \`Project\`."""
enum ProjectOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  NAME_ASC
  NAME_DESC
  DESCRIPTION_ASC
  DESCRIPTION_DESC
  PREFIX_ASC
  PREFIX_DESC
  ORGANIZATION_ID_ASC
  ORGANIZATION_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  PROJECT_COLUMN_ID_ASC
  PROJECT_COLUMN_ID_DESC
  SLUG_ASC
  SLUG_DESC
  COLUMN_INDEX_ASC
  COLUMN_INDEX_DESC
  IS_PUBLIC_ASC
  IS_PUBLIC_DESC
  NEXT_TASK_NUMBER_ASC
  NEXT_TASK_NUMBER_DESC
  COLOR_ASC
  COLOR_DESC
  IMAGE_ASC
  IMAGE_DESC
  IMAGE_LQIP_ASC
  IMAGE_LQIP_DESC
}

"""A connection to a list of \`Column\` values."""
type ColumnConnection {
  """A list of \`Column\` objects."""
  nodes: [Column!]!

  """
  A list of edges which contains the \`Column\` and cursor to aid in pagination.
  """
  edges: [ColumnEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Column\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: ColumnAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Column\` for these aggregates."""
    groupBy: [ColumnGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: ColumnHavingInput
  ): [ColumnAggregates!]
}

type Column implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  title: String!
  projectId: UUID!
  createdAt: Datetime!
  updatedAt: Datetime!
  index: String!
  icon: String
  isDone: Boolean!

  """Reads a single \`Project\` that is related to this \`Column\`."""
  project: Project

  """Reads and enables pagination through a set of \`Task\`."""
  tasks(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskFilter

    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskConnection!
}

"""A \`Column\` edge in the connection."""
type ColumnEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Column\` at the end of the edge."""
  node: Column!
}

type ColumnAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: ColumnDistinctCountAggregates
}

type ColumnDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of title across the matching connection"""
  title: BigInt

  """Distinct count of projectId across the matching connection"""
  projectId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of index across the matching connection"""
  index: BigInt

  """Distinct count of icon across the matching connection"""
  icon: BigInt

  """Distinct count of isDone across the matching connection"""
  isDone: BigInt
}

"""Grouping methods for \`Column\` for usage during aggregation."""
enum ColumnGroupBy {
  TITLE
  PROJECT_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  INDEX
  ICON
  IS_DONE
}

"""Conditions for \`Column\` aggregates."""
input ColumnHavingInput {
  AND: [ColumnHavingInput!]
  OR: [ColumnHavingInput!]
  sum: ColumnHavingSumInput
  distinctCount: ColumnHavingDistinctCountInput
  min: ColumnHavingMinInput
  max: ColumnHavingMaxInput
  average: ColumnHavingAverageInput
  stddevSample: ColumnHavingStddevSampleInput
  stddevPopulation: ColumnHavingStddevPopulationInput
  varianceSample: ColumnHavingVarianceSampleInput
  variancePopulation: ColumnHavingVariancePopulationInput
}

input ColumnHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ColumnHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Column\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input ColumnCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`title\` field."""
  title: String

  """Checks for equality with the object’s \`projectId\` field."""
  projectId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`index\` field."""
  index: String

  """Checks for equality with the object’s \`icon\` field."""
  icon: String

  """Checks for equality with the object’s \`isDone\` field."""
  isDone: Boolean
}

"""
A filter to be used against \`Column\` object types. All fields are combined with a logical ‘and.’
"""
input ColumnFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`title\` field."""
  title: StringFilter

  """Filter by the object’s \`projectId\` field."""
  projectId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`index\` field."""
  index: StringFilter

  """Filter by the object’s \`icon\` field."""
  icon: StringFilter

  """Filter by the object’s \`isDone\` field."""
  isDone: BooleanFilter

  """Checks for all expressions in this list."""
  and: [ColumnFilter!]

  """Checks for any expressions in this list."""
  or: [ColumnFilter!]

  """Negates the expression."""
  not: ColumnFilter
}

"""Methods to use when ordering \`Column\`."""
enum ColumnOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  TITLE_ASC
  TITLE_DESC
  PROJECT_ID_ASC
  PROJECT_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  INDEX_ASC
  INDEX_DESC
  ICON_ASC
  ICON_DESC
  IS_DONE_ASC
  IS_DONE_DESC
}

"""A connection to a list of \`Label\` values."""
type LabelConnection {
  """A list of \`Label\` objects."""
  nodes: [Label!]!

  """
  A list of edges which contains the \`Label\` and cursor to aid in pagination.
  """
  edges: [LabelEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Label\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: LabelAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Label\` for these aggregates."""
    groupBy: [LabelGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: LabelHavingInput
  ): [LabelAggregates!]
}

type Label implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  name: String!
  color: String!
  projectId: UUID
  createdAt: Datetime!
  updatedAt: Datetime!
  icon: String
  organizationId: String

  """Reads a single \`Project\` that is related to this \`Label\`."""
  project: Project

  """Reads and enables pagination through a set of \`TaskLabel\`."""
  taskLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskLabelFilter

    """The method to use when ordering \`TaskLabel\`."""
    orderBy: [TaskLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskLabelConnection!
}

"""A connection to a list of \`TaskLabel\` values."""
type TaskLabelConnection {
  """A list of \`TaskLabel\` objects."""
  nodes: [TaskLabel!]!

  """
  A list of edges which contains the \`TaskLabel\` and cursor to aid in pagination.
  """
  edges: [TaskLabelEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`TaskLabel\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: TaskLabelAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`TaskLabel\` for these aggregates."""
    groupBy: [TaskLabelGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: TaskLabelHavingInput
  ): [TaskLabelAggregates!]
}

type TaskLabel implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  taskId: UUID!
  labelId: UUID!
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads a single \`Label\` that is related to this \`TaskLabel\`."""
  label: Label

  """Reads a single \`Task\` that is related to this \`TaskLabel\`."""
  task: Task
}

"""A \`TaskLabel\` edge in the connection."""
type TaskLabelEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`TaskLabel\` at the end of the edge."""
  node: TaskLabel!
}

type TaskLabelAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: TaskLabelDistinctCountAggregates
}

type TaskLabelDistinctCountAggregates {
  """Distinct count of taskId across the matching connection"""
  taskId: BigInt

  """Distinct count of labelId across the matching connection"""
  labelId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

"""Grouping methods for \`TaskLabel\` for usage during aggregation."""
enum TaskLabelGroupBy {
  TASK_ID
  LABEL_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`TaskLabel\` aggregates."""
input TaskLabelHavingInput {
  AND: [TaskLabelHavingInput!]
  OR: [TaskLabelHavingInput!]
  sum: TaskLabelHavingSumInput
  distinctCount: TaskLabelHavingDistinctCountInput
  min: TaskLabelHavingMinInput
  max: TaskLabelHavingMaxInput
  average: TaskLabelHavingAverageInput
  stddevSample: TaskLabelHavingStddevSampleInput
  stddevPopulation: TaskLabelHavingStddevPopulationInput
  varianceSample: TaskLabelHavingVarianceSampleInput
  variancePopulation: TaskLabelHavingVariancePopulationInput
}

input TaskLabelHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input TaskLabelHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`TaskLabel\` object types. All fields are tested
for equality and combined with a logical ‘and.’
"""
input TaskLabelCondition {
  """Checks for equality with the object’s \`taskId\` field."""
  taskId: UUID

  """Checks for equality with the object’s \`labelId\` field."""
  labelId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""Methods to use when ordering \`TaskLabel\`."""
enum TaskLabelOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  TASK_ID_ASC
  TASK_ID_DESC
  LABEL_ID_ASC
  LABEL_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A \`Label\` edge in the connection."""
type LabelEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Label\` at the end of the edge."""
  node: Label!
}

type LabelAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: LabelDistinctCountAggregates
}

type LabelDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of name across the matching connection"""
  name: BigInt

  """Distinct count of color across the matching connection"""
  color: BigInt

  """Distinct count of projectId across the matching connection"""
  projectId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of icon across the matching connection"""
  icon: BigInt

  """Distinct count of organizationId across the matching connection"""
  organizationId: BigInt
}

"""Grouping methods for \`Label\` for usage during aggregation."""
enum LabelGroupBy {
  NAME
  COLOR
  PROJECT_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  ICON
  ORGANIZATION_ID
}

"""Conditions for \`Label\` aggregates."""
input LabelHavingInput {
  AND: [LabelHavingInput!]
  OR: [LabelHavingInput!]
  sum: LabelHavingSumInput
  distinctCount: LabelHavingDistinctCountInput
  min: LabelHavingMinInput
  max: LabelHavingMaxInput
  average: LabelHavingAverageInput
  stddevSample: LabelHavingStddevSampleInput
  stddevPopulation: LabelHavingStddevPopulationInput
  varianceSample: LabelHavingVarianceSampleInput
  variancePopulation: LabelHavingVariancePopulationInput
}

input LabelHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input LabelHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Label\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input LabelCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`name\` field."""
  name: String

  """Checks for equality with the object’s \`color\` field."""
  color: String

  """Checks for equality with the object’s \`projectId\` field."""
  projectId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`icon\` field."""
  icon: String

  """Checks for equality with the object’s \`organizationId\` field."""
  organizationId: String
}

"""
A filter to be used against \`Label\` object types. All fields are combined with a logical ‘and.’
"""
input LabelFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`name\` field."""
  name: StringFilter

  """Filter by the object’s \`color\` field."""
  color: StringFilter

  """Filter by the object’s \`projectId\` field."""
  projectId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`icon\` field."""
  icon: StringFilter

  """Filter by the object’s \`organizationId\` field."""
  organizationId: StringFilter

  """Checks for all expressions in this list."""
  and: [LabelFilter!]

  """Checks for any expressions in this list."""
  or: [LabelFilter!]

  """Negates the expression."""
  not: LabelFilter
}

"""Methods to use when ordering \`Label\`."""
enum LabelOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  NAME_ASC
  NAME_DESC
  COLOR_ASC
  COLOR_DESC
  PROJECT_ID_ASC
  PROJECT_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  ICON_ASC
  ICON_DESC
  ORGANIZATION_ID_ASC
  ORGANIZATION_ID_DESC
}

"""
A condition to be used against \`UserPreference\` object types. All fields are
tested for equality and combined with a logical ‘and.’
"""
input UserPreferenceCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`userId\` field."""
  userId: UUID

  """Checks for equality with the object’s \`projectId\` field."""
  projectId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`viewMode\` field."""
  viewMode: String

  """Checks for equality with the object’s \`pinOrder\` field."""
  pinOrder: Int
}

"""
A filter to be used against \`UserPreference\` object types. All fields are combined with a logical ‘and.’
"""
input UserPreferenceFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`userId\` field."""
  userId: UUIDFilter

  """Filter by the object’s \`projectId\` field."""
  projectId: UUIDFilter

  """Filter by the object’s \`hiddenColumnIds\` field."""
  hiddenColumnIds: StringListFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`viewMode\` field."""
  viewMode: StringFilter

  """Filter by the object’s \`pinOrder\` field."""
  pinOrder: IntFilter

  """Checks for all expressions in this list."""
  and: [UserPreferenceFilter!]

  """Checks for any expressions in this list."""
  or: [UserPreferenceFilter!]

  """Negates the expression."""
  not: UserPreferenceFilter
}

"""
A filter to be used against String List fields. All fields are combined with a logical ‘and.’
"""
input StringListFilter {
  """
  Is null (if \`true\` is specified) or is not null (if \`false\` is specified).
  """
  isNull: Boolean

  """Equal to the specified value."""
  equalTo: [String]

  """Not equal to the specified value."""
  notEqualTo: [String]

  """
  Not equal to the specified value, treating null like an ordinary value.
  """
  distinctFrom: [String]

  """Equal to the specified value, treating null like an ordinary value."""
  notDistinctFrom: [String]

  """Less than the specified value."""
  lessThan: [String]

  """Less than or equal to the specified value."""
  lessThanOrEqualTo: [String]

  """Greater than the specified value."""
  greaterThan: [String]

  """Greater than or equal to the specified value."""
  greaterThanOrEqualTo: [String]

  """Contains the specified list of values."""
  contains: [String]

  """Contained by the specified list of values."""
  containedBy: [String]

  """Overlaps the specified list of values."""
  overlaps: [String]

  """Any array item is equal to the specified value."""
  anyEqualTo: String

  """Any array item is not equal to the specified value."""
  anyNotEqualTo: String

  """Any array item is less than the specified value."""
  anyLessThan: String

  """Any array item is less than or equal to the specified value."""
  anyLessThanOrEqualTo: String

  """Any array item is greater than the specified value."""
  anyGreaterThan: String

  """Any array item is greater than or equal to the specified value."""
  anyGreaterThanOrEqualTo: String
}

"""Methods to use when ordering \`UserPreference\`."""
enum UserPreferenceOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  USER_ID_ASC
  USER_ID_DESC
  PROJECT_ID_ASC
  PROJECT_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  VIEW_MODE_ASC
  VIEW_MODE_DESC
  PIN_ORDER_ASC
  PIN_ORDER_DESC
}

"""A connection to a list of \`ProjectProjectLabel\` values."""
type ProjectProjectLabelConnection {
  """A list of \`ProjectProjectLabel\` objects."""
  nodes: [ProjectProjectLabel!]!

  """
  A list of edges which contains the \`ProjectProjectLabel\` and cursor to aid in pagination.
  """
  edges: [ProjectProjectLabelEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """
  The count of *all* \`ProjectProjectLabel\` you could get from the connection.
  """
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: ProjectProjectLabelAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """
    The method to use when grouping \`ProjectProjectLabel\` for these aggregates.
    """
    groupBy: [ProjectProjectLabelGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: ProjectProjectLabelHavingInput
  ): [ProjectProjectLabelAggregates!]
}

type ProjectProjectLabel implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  projectId: UUID!
  projectLabelId: UUID!
  createdAt: Datetime!

  """
  Reads a single \`Project\` that is related to this \`ProjectProjectLabel\`.
  """
  project: Project

  """
  Reads a single \`ProjectLabel\` that is related to this \`ProjectProjectLabel\`.
  """
  projectLabel: ProjectLabel
}

type ProjectLabel implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  name: String!
  color: String!
  icon: String
  organizationId: String!
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads and enables pagination through a set of \`ProjectProjectLabel\`."""
  projectProjectLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectProjectLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectProjectLabelFilter

    """The method to use when ordering \`ProjectProjectLabel\`."""
    orderBy: [ProjectProjectLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectProjectLabelConnection!
}

"""
A condition to be used against \`ProjectProjectLabel\` object types. All fields
are tested for equality and combined with a logical ‘and.’
"""
input ProjectProjectLabelCondition {
  """Checks for equality with the object’s \`projectId\` field."""
  projectId: UUID

  """Checks for equality with the object’s \`projectLabelId\` field."""
  projectLabelId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime
}

"""
A filter to be used against \`ProjectProjectLabel\` object types. All fields are combined with a logical ‘and.’
"""
input ProjectProjectLabelFilter {
  """Filter by the object’s \`projectId\` field."""
  projectId: UUIDFilter

  """Filter by the object’s \`projectLabelId\` field."""
  projectLabelId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [ProjectProjectLabelFilter!]

  """Checks for any expressions in this list."""
  or: [ProjectProjectLabelFilter!]

  """Negates the expression."""
  not: ProjectProjectLabelFilter
}

"""Methods to use when ordering \`ProjectProjectLabel\`."""
enum ProjectProjectLabelOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  PROJECT_ID_ASC
  PROJECT_ID_DESC
  PROJECT_LABEL_ID_ASC
  PROJECT_LABEL_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
}

"""A \`ProjectProjectLabel\` edge in the connection."""
type ProjectProjectLabelEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`ProjectProjectLabel\` at the end of the edge."""
  node: ProjectProjectLabel!
}

type ProjectProjectLabelAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: ProjectProjectLabelDistinctCountAggregates
}

type ProjectProjectLabelDistinctCountAggregates {
  """Distinct count of projectId across the matching connection"""
  projectId: BigInt

  """Distinct count of projectLabelId across the matching connection"""
  projectLabelId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt
}

"""
Grouping methods for \`ProjectProjectLabel\` for usage during aggregation.
"""
enum ProjectProjectLabelGroupBy {
  PROJECT_ID
  PROJECT_LABEL_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`ProjectProjectLabel\` aggregates."""
input ProjectProjectLabelHavingInput {
  AND: [ProjectProjectLabelHavingInput!]
  OR: [ProjectProjectLabelHavingInput!]
  sum: ProjectProjectLabelHavingSumInput
  distinctCount: ProjectProjectLabelHavingDistinctCountInput
  min: ProjectProjectLabelHavingMinInput
  max: ProjectProjectLabelHavingMaxInput
  average: ProjectProjectLabelHavingAverageInput
  stddevSample: ProjectProjectLabelHavingStddevSampleInput
  stddevPopulation: ProjectProjectLabelHavingStddevPopulationInput
  varianceSample: ProjectProjectLabelHavingVarianceSampleInput
  variancePopulation: ProjectProjectLabelHavingVariancePopulationInput
}

input ProjectProjectLabelHavingSumInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingMinInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingMaxInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingAverageInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
}

input ProjectProjectLabelHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
}

"""A connection to a list of \`ProjectLink\` values."""
type ProjectLinkConnection {
  """A list of \`ProjectLink\` objects."""
  nodes: [ProjectLink!]!

  """
  A list of edges which contains the \`ProjectLink\` and cursor to aid in pagination.
  """
  edges: [ProjectLinkEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`ProjectLink\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: ProjectLinkAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`ProjectLink\` for these aggregates."""
    groupBy: [ProjectLinkGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: ProjectLinkHavingInput
  ): [ProjectLinkAggregates!]
}

type ProjectLink implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  projectId: UUID!
  url: String!
  title: String
  order: Int!
  createdAt: Datetime!
  updatedAt: Datetime!

  """Reads a single \`Project\` that is related to this \`ProjectLink\`."""
  project: Project
}

"""A \`ProjectLink\` edge in the connection."""
type ProjectLinkEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`ProjectLink\` at the end of the edge."""
  node: ProjectLink!
}

type ProjectLinkAggregates {
  keys: [String]

  """
  Sum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  sum: ProjectLinkSumAggregates

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: ProjectLinkDistinctCountAggregates

  """
  Minimum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  min: ProjectLinkMinAggregates

  """
  Maximum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  max: ProjectLinkMaxAggregates

  """
  Mean average aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  average: ProjectLinkAverageAggregates

  """
  Sample standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevSample: ProjectLinkStddevSampleAggregates

  """
  Population standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevPopulation: ProjectLinkStddevPopulationAggregates

  """
  Sample variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  varianceSample: ProjectLinkVarianceSampleAggregates

  """
  Population variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  variancePopulation: ProjectLinkVariancePopulationAggregates
}

type ProjectLinkSumAggregates {
  """Sum of order across the matching connection"""
  order: BigInt!
}

type ProjectLinkDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of projectId across the matching connection"""
  projectId: BigInt

  """Distinct count of url across the matching connection"""
  url: BigInt

  """Distinct count of title across the matching connection"""
  title: BigInt

  """Distinct count of order across the matching connection"""
  order: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

type ProjectLinkMinAggregates {
  """Minimum of order across the matching connection"""
  order: Int
}

type ProjectLinkMaxAggregates {
  """Maximum of order across the matching connection"""
  order: Int
}

type ProjectLinkAverageAggregates {
  """Mean average of order across the matching connection"""
  order: BigFloat
}

type ProjectLinkStddevSampleAggregates {
  """Sample standard deviation of order across the matching connection"""
  order: BigFloat
}

type ProjectLinkStddevPopulationAggregates {
  """Population standard deviation of order across the matching connection"""
  order: BigFloat
}

type ProjectLinkVarianceSampleAggregates {
  """Sample variance of order across the matching connection"""
  order: BigFloat
}

type ProjectLinkVariancePopulationAggregates {
  """Population variance of order across the matching connection"""
  order: BigFloat
}

"""Grouping methods for \`ProjectLink\` for usage during aggregation."""
enum ProjectLinkGroupBy {
  PROJECT_ID
  URL
  TITLE
  ORDER
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`ProjectLink\` aggregates."""
input ProjectLinkHavingInput {
  AND: [ProjectLinkHavingInput!]
  OR: [ProjectLinkHavingInput!]
  sum: ProjectLinkHavingSumInput
  distinctCount: ProjectLinkHavingDistinctCountInput
  min: ProjectLinkHavingMinInput
  max: ProjectLinkHavingMaxInput
  average: ProjectLinkHavingAverageInput
  stddevSample: ProjectLinkHavingStddevSampleInput
  stddevPopulation: ProjectLinkHavingStddevPopulationInput
  varianceSample: ProjectLinkHavingVarianceSampleInput
  variancePopulation: ProjectLinkHavingVariancePopulationInput
}

input ProjectLinkHavingSumInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingDistinctCountInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingMinInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingMaxInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingAverageInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingStddevSampleInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingStddevPopulationInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingVarianceSampleInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLinkHavingVariancePopulationInput {
  order: HavingIntFilter
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`ProjectLink\` object types. All fields are tested
for equality and combined with a logical ‘and.’
"""
input ProjectLinkCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`projectId\` field."""
  projectId: UUID

  """Checks for equality with the object’s \`url\` field."""
  url: String

  """Checks for equality with the object’s \`title\` field."""
  title: String

  """Checks for equality with the object’s \`order\` field."""
  order: Int

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""
A filter to be used against \`ProjectLink\` object types. All fields are combined with a logical ‘and.’
"""
input ProjectLinkFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`projectId\` field."""
  projectId: UUIDFilter

  """Filter by the object’s \`url\` field."""
  url: StringFilter

  """Filter by the object’s \`title\` field."""
  title: StringFilter

  """Filter by the object’s \`order\` field."""
  order: IntFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [ProjectLinkFilter!]

  """Checks for any expressions in this list."""
  or: [ProjectLinkFilter!]

  """Negates the expression."""
  not: ProjectLinkFilter
}

"""Methods to use when ordering \`ProjectLink\`."""
enum ProjectLinkOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  PROJECT_ID_ASC
  PROJECT_ID_DESC
  URL_ASC
  URL_DESC
  TITLE_ASC
  TITLE_DESC
  ORDER_ASC
  ORDER_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A \`UserPreference\` edge in the connection."""
type UserPreferenceEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`UserPreference\` at the end of the edge."""
  node: UserPreference!
}

type UserPreferenceAggregates {
  keys: [String]

  """
  Sum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  sum: UserPreferenceSumAggregates

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: UserPreferenceDistinctCountAggregates

  """
  Minimum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  min: UserPreferenceMinAggregates

  """
  Maximum aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  max: UserPreferenceMaxAggregates

  """
  Mean average aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  average: UserPreferenceAverageAggregates

  """
  Sample standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevSample: UserPreferenceStddevSampleAggregates

  """
  Population standard deviation aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  stddevPopulation: UserPreferenceStddevPopulationAggregates

  """
  Sample variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  varianceSample: UserPreferenceVarianceSampleAggregates

  """
  Population variance aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  variancePopulation: UserPreferenceVariancePopulationAggregates
}

type UserPreferenceSumAggregates {
  """Sum of pinOrder across the matching connection"""
  pinOrder: BigInt!
}

type UserPreferenceDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of userId across the matching connection"""
  userId: BigInt

  """Distinct count of projectId across the matching connection"""
  projectId: BigInt

  """Distinct count of hiddenColumnIds across the matching connection"""
  hiddenColumnIds: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of viewMode across the matching connection"""
  viewMode: BigInt

  """Distinct count of pinOrder across the matching connection"""
  pinOrder: BigInt
}

type UserPreferenceMinAggregates {
  """Minimum of pinOrder across the matching connection"""
  pinOrder: Int
}

type UserPreferenceMaxAggregates {
  """Maximum of pinOrder across the matching connection"""
  pinOrder: Int
}

type UserPreferenceAverageAggregates {
  """Mean average of pinOrder across the matching connection"""
  pinOrder: BigFloat
}

type UserPreferenceStddevSampleAggregates {
  """Sample standard deviation of pinOrder across the matching connection"""
  pinOrder: BigFloat
}

type UserPreferenceStddevPopulationAggregates {
  """
  Population standard deviation of pinOrder across the matching connection
  """
  pinOrder: BigFloat
}

type UserPreferenceVarianceSampleAggregates {
  """Sample variance of pinOrder across the matching connection"""
  pinOrder: BigFloat
}

type UserPreferenceVariancePopulationAggregates {
  """Population variance of pinOrder across the matching connection"""
  pinOrder: BigFloat
}

"""Grouping methods for \`UserPreference\` for usage during aggregation."""
enum UserPreferenceGroupBy {
  USER_ID
  PROJECT_ID
  HIDDEN_COLUMN_IDS
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  VIEW_MODE
  PIN_ORDER
}

"""Conditions for \`UserPreference\` aggregates."""
input UserPreferenceHavingInput {
  AND: [UserPreferenceHavingInput!]
  OR: [UserPreferenceHavingInput!]
  sum: UserPreferenceHavingSumInput
  distinctCount: UserPreferenceHavingDistinctCountInput
  min: UserPreferenceHavingMinInput
  max: UserPreferenceHavingMaxInput
  average: UserPreferenceHavingAverageInput
  stddevSample: UserPreferenceHavingStddevSampleInput
  stddevPopulation: UserPreferenceHavingStddevPopulationInput
  varianceSample: UserPreferenceHavingVarianceSampleInput
  variancePopulation: UserPreferenceHavingVariancePopulationInput
}

input UserPreferenceHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

input UserPreferenceHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  pinOrder: HavingIntFilter
}

type NotificationPreference implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  userId: UUID!
  emailTaskAssigned: Boolean!
  createdAt: Datetime!
  updatedAt: Datetime!
  taskAssignedCadence: String!
  emailTaskComment: Boolean!
  emailTaskMention: Boolean!
  emailTaskMoved: Boolean!

  """
  Reads a single \`User\` that is related to this \`NotificationPreference\`.
  """
  user: User
}

type Setting implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  createdAt: Datetime!
  updatedAt: Datetime!
  viewMode: String!
  billingAccountId: String
  organizationId: String!
  subscriptionId: String
  deletedAt: Datetime
  deletionReason: String
}

type LinkUnfurl implements Node {
  """
  A globally unique identifier. Can be used in various places throughout the system to identify this single value.
  """
  id: ID!
  rowId: UUID!
  url: String!
  urlHash: String!
  status: String!
  title: String
  description: String
  imageUrl: String
  faviconDataUri: String
  fetchedAt: Datetime!
  createdAt: Datetime!
  updatedAt: Datetime!
}

"""A connection to a list of \`NotificationPreference\` values."""
type NotificationPreferenceConnection {
  """A list of \`NotificationPreference\` objects."""
  nodes: [NotificationPreference!]!

  """
  A list of edges which contains the \`NotificationPreference\` and cursor to aid in pagination.
  """
  edges: [NotificationPreferenceEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """
  The count of *all* \`NotificationPreference\` you could get from the connection.
  """
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: NotificationPreferenceAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """
    The method to use when grouping \`NotificationPreference\` for these aggregates.
    """
    groupBy: [NotificationPreferenceGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: NotificationPreferenceHavingInput
  ): [NotificationPreferenceAggregates!]
}

"""A \`NotificationPreference\` edge in the connection."""
type NotificationPreferenceEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`NotificationPreference\` at the end of the edge."""
  node: NotificationPreference!
}

type NotificationPreferenceAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: NotificationPreferenceDistinctCountAggregates
}

type NotificationPreferenceDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of userId across the matching connection"""
  userId: BigInt

  """Distinct count of emailTaskAssigned across the matching connection"""
  emailTaskAssigned: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of taskAssignedCadence across the matching connection"""
  taskAssignedCadence: BigInt

  """Distinct count of emailTaskComment across the matching connection"""
  emailTaskComment: BigInt

  """Distinct count of emailTaskMention across the matching connection"""
  emailTaskMention: BigInt

  """Distinct count of emailTaskMoved across the matching connection"""
  emailTaskMoved: BigInt
}

"""
Grouping methods for \`NotificationPreference\` for usage during aggregation.
"""
enum NotificationPreferenceGroupBy {
  EMAIL_TASK_ASSIGNED
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  TASK_ASSIGNED_CADENCE
  EMAIL_TASK_COMMENT
  EMAIL_TASK_MENTION
  EMAIL_TASK_MOVED
}

"""Conditions for \`NotificationPreference\` aggregates."""
input NotificationPreferenceHavingInput {
  AND: [NotificationPreferenceHavingInput!]
  OR: [NotificationPreferenceHavingInput!]
  sum: NotificationPreferenceHavingSumInput
  distinctCount: NotificationPreferenceHavingDistinctCountInput
  min: NotificationPreferenceHavingMinInput
  max: NotificationPreferenceHavingMaxInput
  average: NotificationPreferenceHavingAverageInput
  stddevSample: NotificationPreferenceHavingStddevSampleInput
  stddevPopulation: NotificationPreferenceHavingStddevPopulationInput
  varianceSample: NotificationPreferenceHavingVarianceSampleInput
  variancePopulation: NotificationPreferenceHavingVariancePopulationInput
}

input NotificationPreferenceHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input NotificationPreferenceHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`NotificationPreference\` object types. All fields
are tested for equality and combined with a logical ‘and.’
"""
input NotificationPreferenceCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`userId\` field."""
  userId: UUID

  """Checks for equality with the object’s \`emailTaskAssigned\` field."""
  emailTaskAssigned: Boolean

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`taskAssignedCadence\` field."""
  taskAssignedCadence: String

  """Checks for equality with the object’s \`emailTaskComment\` field."""
  emailTaskComment: Boolean

  """Checks for equality with the object’s \`emailTaskMention\` field."""
  emailTaskMention: Boolean

  """Checks for equality with the object’s \`emailTaskMoved\` field."""
  emailTaskMoved: Boolean
}

"""
A filter to be used against \`NotificationPreference\` object types. All fields are combined with a logical ‘and.’
"""
input NotificationPreferenceFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`userId\` field."""
  userId: UUIDFilter

  """Filter by the object’s \`emailTaskAssigned\` field."""
  emailTaskAssigned: BooleanFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`taskAssignedCadence\` field."""
  taskAssignedCadence: StringFilter

  """Filter by the object’s \`emailTaskComment\` field."""
  emailTaskComment: BooleanFilter

  """Filter by the object’s \`emailTaskMention\` field."""
  emailTaskMention: BooleanFilter

  """Filter by the object’s \`emailTaskMoved\` field."""
  emailTaskMoved: BooleanFilter

  """Checks for all expressions in this list."""
  and: [NotificationPreferenceFilter!]

  """Checks for any expressions in this list."""
  or: [NotificationPreferenceFilter!]

  """Negates the expression."""
  not: NotificationPreferenceFilter
}

"""Methods to use when ordering \`NotificationPreference\`."""
enum NotificationPreferenceOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  USER_ID_ASC
  USER_ID_DESC
  EMAIL_TASK_ASSIGNED_ASC
  EMAIL_TASK_ASSIGNED_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  TASK_ASSIGNED_CADENCE_ASC
  TASK_ASSIGNED_CADENCE_DESC
  EMAIL_TASK_COMMENT_ASC
  EMAIL_TASK_COMMENT_DESC
  EMAIL_TASK_MENTION_ASC
  EMAIL_TASK_MENTION_DESC
  EMAIL_TASK_MOVED_ASC
  EMAIL_TASK_MOVED_DESC
}

"""A connection to a list of \`ProjectColumn\` values."""
type ProjectColumnConnection {
  """A list of \`ProjectColumn\` objects."""
  nodes: [ProjectColumn!]!

  """
  A list of edges which contains the \`ProjectColumn\` and cursor to aid in pagination.
  """
  edges: [ProjectColumnEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`ProjectColumn\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: ProjectColumnAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`ProjectColumn\` for these aggregates."""
    groupBy: [ProjectColumnGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: ProjectColumnHavingInput
  ): [ProjectColumnAggregates!]
}

"""A \`ProjectColumn\` edge in the connection."""
type ProjectColumnEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`ProjectColumn\` at the end of the edge."""
  node: ProjectColumn!
}

type ProjectColumnAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: ProjectColumnDistinctCountAggregates
}

type ProjectColumnDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of icon across the matching connection"""
  icon: BigInt

  """Distinct count of title across the matching connection"""
  title: BigInt

  """Distinct count of organizationId across the matching connection"""
  organizationId: BigInt

  """Distinct count of index across the matching connection"""
  index: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

"""Grouping methods for \`ProjectColumn\` for usage during aggregation."""
enum ProjectColumnGroupBy {
  ICON
  TITLE
  ORGANIZATION_ID
  INDEX
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`ProjectColumn\` aggregates."""
input ProjectColumnHavingInput {
  AND: [ProjectColumnHavingInput!]
  OR: [ProjectColumnHavingInput!]
  sum: ProjectColumnHavingSumInput
  distinctCount: ProjectColumnHavingDistinctCountInput
  min: ProjectColumnHavingMinInput
  max: ProjectColumnHavingMaxInput
  average: ProjectColumnHavingAverageInput
  stddevSample: ProjectColumnHavingStddevSampleInput
  stddevPopulation: ProjectColumnHavingStddevPopulationInput
  varianceSample: ProjectColumnHavingVarianceSampleInput
  variancePopulation: ProjectColumnHavingVariancePopulationInput
}

input ProjectColumnHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectColumnHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`ProjectColumn\` object types. All fields are
tested for equality and combined with a logical ‘and.’
"""
input ProjectColumnCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`icon\` field."""
  icon: String

  """Checks for equality with the object’s \`title\` field."""
  title: String

  """Checks for equality with the object’s \`organizationId\` field."""
  organizationId: String

  """Checks for equality with the object’s \`index\` field."""
  index: String

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""
A filter to be used against \`ProjectColumn\` object types. All fields are combined with a logical ‘and.’
"""
input ProjectColumnFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`icon\` field."""
  icon: StringFilter

  """Filter by the object’s \`title\` field."""
  title: StringFilter

  """Filter by the object’s \`organizationId\` field."""
  organizationId: StringFilter

  """Filter by the object’s \`index\` field."""
  index: StringFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [ProjectColumnFilter!]

  """Checks for any expressions in this list."""
  or: [ProjectColumnFilter!]

  """Negates the expression."""
  not: ProjectColumnFilter
}

"""Methods to use when ordering \`ProjectColumn\`."""
enum ProjectColumnOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  ICON_ASC
  ICON_DESC
  TITLE_ASC
  TITLE_DESC
  ORGANIZATION_ID_ASC
  ORGANIZATION_ID_DESC
  INDEX_ASC
  INDEX_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A connection to a list of \`ProjectLabel\` values."""
type ProjectLabelConnection {
  """A list of \`ProjectLabel\` objects."""
  nodes: [ProjectLabel!]!

  """
  A list of edges which contains the \`ProjectLabel\` and cursor to aid in pagination.
  """
  edges: [ProjectLabelEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`ProjectLabel\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: ProjectLabelAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`ProjectLabel\` for these aggregates."""
    groupBy: [ProjectLabelGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: ProjectLabelHavingInput
  ): [ProjectLabelAggregates!]
}

"""A \`ProjectLabel\` edge in the connection."""
type ProjectLabelEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`ProjectLabel\` at the end of the edge."""
  node: ProjectLabel!
}

type ProjectLabelAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: ProjectLabelDistinctCountAggregates
}

type ProjectLabelDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of name across the matching connection"""
  name: BigInt

  """Distinct count of color across the matching connection"""
  color: BigInt

  """Distinct count of icon across the matching connection"""
  icon: BigInt

  """Distinct count of organizationId across the matching connection"""
  organizationId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

"""Grouping methods for \`ProjectLabel\` for usage during aggregation."""
enum ProjectLabelGroupBy {
  NAME
  COLOR
  ICON
  ORGANIZATION_ID
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`ProjectLabel\` aggregates."""
input ProjectLabelHavingInput {
  AND: [ProjectLabelHavingInput!]
  OR: [ProjectLabelHavingInput!]
  sum: ProjectLabelHavingSumInput
  distinctCount: ProjectLabelHavingDistinctCountInput
  min: ProjectLabelHavingMinInput
  max: ProjectLabelHavingMaxInput
  average: ProjectLabelHavingAverageInput
  stddevSample: ProjectLabelHavingStddevSampleInput
  stddevPopulation: ProjectLabelHavingStddevPopulationInput
  varianceSample: ProjectLabelHavingVarianceSampleInput
  variancePopulation: ProjectLabelHavingVariancePopulationInput
}

input ProjectLabelHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input ProjectLabelHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`ProjectLabel\` object types. All fields are
tested for equality and combined with a logical ‘and.’
"""
input ProjectLabelCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`name\` field."""
  name: String

  """Checks for equality with the object’s \`color\` field."""
  color: String

  """Checks for equality with the object’s \`icon\` field."""
  icon: String

  """Checks for equality with the object’s \`organizationId\` field."""
  organizationId: String

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""
A filter to be used against \`ProjectLabel\` object types. All fields are combined with a logical ‘and.’
"""
input ProjectLabelFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`name\` field."""
  name: StringFilter

  """Filter by the object’s \`color\` field."""
  color: StringFilter

  """Filter by the object’s \`icon\` field."""
  icon: StringFilter

  """Filter by the object’s \`organizationId\` field."""
  organizationId: StringFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Checks for all expressions in this list."""
  and: [ProjectLabelFilter!]

  """Checks for any expressions in this list."""
  or: [ProjectLabelFilter!]

  """Negates the expression."""
  not: ProjectLabelFilter
}

"""Methods to use when ordering \`ProjectLabel\`."""
enum ProjectLabelOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  NAME_ASC
  NAME_DESC
  COLOR_ASC
  COLOR_DESC
  ICON_ASC
  ICON_DESC
  ORGANIZATION_ID_ASC
  ORGANIZATION_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""A connection to a list of \`Setting\` values."""
type SettingConnection {
  """A list of \`Setting\` objects."""
  nodes: [Setting!]!

  """
  A list of edges which contains the \`Setting\` and cursor to aid in pagination.
  """
  edges: [SettingEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`Setting\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: SettingAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`Setting\` for these aggregates."""
    groupBy: [SettingGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: SettingHavingInput
  ): [SettingAggregates!]
}

"""A \`Setting\` edge in the connection."""
type SettingEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`Setting\` at the end of the edge."""
  node: Setting!
}

type SettingAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: SettingDistinctCountAggregates
}

type SettingDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt

  """Distinct count of viewMode across the matching connection"""
  viewMode: BigInt

  """Distinct count of billingAccountId across the matching connection"""
  billingAccountId: BigInt

  """Distinct count of organizationId across the matching connection"""
  organizationId: BigInt

  """Distinct count of subscriptionId across the matching connection"""
  subscriptionId: BigInt

  """Distinct count of deletedAt across the matching connection"""
  deletedAt: BigInt

  """Distinct count of deletionReason across the matching connection"""
  deletionReason: BigInt
}

"""Grouping methods for \`Setting\` for usage during aggregation."""
enum SettingGroupBy {
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
  VIEW_MODE
  BILLING_ACCOUNT_ID
  SUBSCRIPTION_ID
  DELETED_AT
  DELETED_AT_TRUNCATED_TO_HOUR
  DELETED_AT_TRUNCATED_TO_DAY
  DELETION_REASON
}

"""Conditions for \`Setting\` aggregates."""
input SettingHavingInput {
  AND: [SettingHavingInput!]
  OR: [SettingHavingInput!]
  sum: SettingHavingSumInput
  distinctCount: SettingHavingDistinctCountInput
  min: SettingHavingMinInput
  max: SettingHavingMaxInput
  average: SettingHavingAverageInput
  stddevSample: SettingHavingStddevSampleInput
  stddevPopulation: SettingHavingStddevPopulationInput
  varianceSample: SettingHavingVarianceSampleInput
  variancePopulation: SettingHavingVariancePopulationInput
}

input SettingHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

input SettingHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
  deletedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`Setting\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input SettingCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime

  """Checks for equality with the object’s \`viewMode\` field."""
  viewMode: String

  """Checks for equality with the object’s \`billingAccountId\` field."""
  billingAccountId: String

  """Checks for equality with the object’s \`organizationId\` field."""
  organizationId: String

  """Checks for equality with the object’s \`subscriptionId\` field."""
  subscriptionId: String

  """Checks for equality with the object’s \`deletedAt\` field."""
  deletedAt: Datetime

  """Checks for equality with the object’s \`deletionReason\` field."""
  deletionReason: String
}

"""
A filter to be used against \`Setting\` object types. All fields are combined with a logical ‘and.’
"""
input SettingFilter {
  """Filter by the object’s \`rowId\` field."""
  rowId: UUIDFilter

  """Filter by the object’s \`createdAt\` field."""
  createdAt: DatetimeFilter

  """Filter by the object’s \`updatedAt\` field."""
  updatedAt: DatetimeFilter

  """Filter by the object’s \`viewMode\` field."""
  viewMode: StringFilter

  """Filter by the object’s \`billingAccountId\` field."""
  billingAccountId: StringFilter

  """Filter by the object’s \`organizationId\` field."""
  organizationId: StringFilter

  """Filter by the object’s \`subscriptionId\` field."""
  subscriptionId: StringFilter

  """Filter by the object’s \`deletedAt\` field."""
  deletedAt: DatetimeFilter

  """Filter by the object’s \`deletionReason\` field."""
  deletionReason: StringFilter

  """Checks for all expressions in this list."""
  and: [SettingFilter!]

  """Checks for any expressions in this list."""
  or: [SettingFilter!]

  """Negates the expression."""
  not: SettingFilter
}

"""Methods to use when ordering \`Setting\`."""
enum SettingOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
  VIEW_MODE_ASC
  VIEW_MODE_DESC
  BILLING_ACCOUNT_ID_ASC
  BILLING_ACCOUNT_ID_DESC
  ORGANIZATION_ID_ASC
  ORGANIZATION_ID_DESC
  SUBSCRIPTION_ID_ASC
  SUBSCRIPTION_ID_DESC
  DELETED_AT_ASC
  DELETED_AT_DESC
  DELETION_REASON_ASC
  DELETION_REASON_DESC
}

"""A connection to a list of \`User\` values."""
type UserConnection {
  """A list of \`User\` objects."""
  nodes: [User!]!

  """
  A list of edges which contains the \`User\` and cursor to aid in pagination.
  """
  edges: [UserEdge!]!

  """Information to aid in pagination."""
  pageInfo: PageInfo!

  """The count of *all* \`User\` you could get from the connection."""
  totalCount: Int!

  """
  Aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  aggregates: UserAggregates

  """
  Grouped aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  groupedAggregates(
    """The method to use when grouping \`User\` for these aggregates."""
    groupBy: [UserGroupBy!]!

    """Conditions on the grouped aggregates."""
    having: UserHavingInput
  ): [UserAggregates!]
}

"""A \`User\` edge in the connection."""
type UserEdge {
  """A cursor for use in pagination."""
  cursor: Cursor

  """The \`User\` at the end of the edge."""
  node: User!
}

type UserAggregates {
  keys: [String]

  """
  Distinct count aggregates across the matching connection (ignoring before/after/first/last/offset)
  """
  distinctCount: UserDistinctCountAggregates
}

type UserDistinctCountAggregates {
  """Distinct count of rowId across the matching connection"""
  rowId: BigInt

  """Distinct count of identityProviderId across the matching connection"""
  identityProviderId: BigInt

  """Distinct count of name across the matching connection"""
  name: BigInt

  """Distinct count of avatarUrl across the matching connection"""
  avatarUrl: BigInt

  """Distinct count of createdAt across the matching connection"""
  createdAt: BigInt

  """Distinct count of updatedAt across the matching connection"""
  updatedAt: BigInt
}

"""Grouping methods for \`User\` for usage during aggregation."""
enum UserGroupBy {
  NAME
  AVATAR_URL
  CREATED_AT
  CREATED_AT_TRUNCATED_TO_HOUR
  CREATED_AT_TRUNCATED_TO_DAY
  UPDATED_AT
  UPDATED_AT_TRUNCATED_TO_HOUR
  UPDATED_AT_TRUNCATED_TO_DAY
}

"""Conditions for \`User\` aggregates."""
input UserHavingInput {
  AND: [UserHavingInput!]
  OR: [UserHavingInput!]
  sum: UserHavingSumInput
  distinctCount: UserHavingDistinctCountInput
  min: UserHavingMinInput
  max: UserHavingMaxInput
  average: UserHavingAverageInput
  stddevSample: UserHavingStddevSampleInput
  stddevPopulation: UserHavingStddevPopulationInput
  varianceSample: UserHavingVarianceSampleInput
  variancePopulation: UserHavingVariancePopulationInput
}

input UserHavingSumInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingDistinctCountInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingMinInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingMaxInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingAverageInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingStddevSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingStddevPopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingVarianceSampleInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

input UserHavingVariancePopulationInput {
  createdAt: HavingDatetimeFilter
  updatedAt: HavingDatetimeFilter
}

"""
A condition to be used against \`User\` object types. All fields are tested for equality and combined with a logical ‘and.’
"""
input UserCondition {
  """Checks for equality with the object’s \`rowId\` field."""
  rowId: UUID

  """Checks for equality with the object’s \`identityProviderId\` field."""
  identityProviderId: UUID

  """Checks for equality with the object’s \`name\` field."""
  name: String

  """Checks for equality with the object’s \`avatarUrl\` field."""
  avatarUrl: String

  """Checks for equality with the object’s \`createdAt\` field."""
  createdAt: Datetime

  """Checks for equality with the object’s \`updatedAt\` field."""
  updatedAt: Datetime
}

"""Methods to use when ordering \`User\`."""
enum UserOrderBy {
  NATURAL
  PRIMARY_KEY_ASC
  PRIMARY_KEY_DESC
  ROW_ID_ASC
  ROW_ID_DESC
  IDENTITY_PROVIDER_ID_ASC
  IDENTITY_PROVIDER_ID_DESC
  NAME_ASC
  NAME_DESC
  AVATAR_URL_ASC
  AVATAR_URL_DESC
  CREATED_AT_ASC
  CREATED_AT_DESC
  UPDATED_AT_ASC
  UPDATED_AT_DESC
}

"""The output of our create \`Assignee\` mutation."""
type CreateAssigneePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Assignee\` that was created by this mutation."""
  assignee: Assignee

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Assignee\`. May be used by Relay 1."""
  assigneeEdge(
    """The method to use when ordering \`Assignee\`."""
    orderBy: [AssigneeOrderBy!]! = [PRIMARY_KEY_ASC]
  ): AssigneeEdge
}

"""All input for the create \`Assignee\` mutation."""
input CreateAssigneeInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Assignee\` to be created by this mutation."""
  assignee: AssigneeInput!
}

"""An input for mutations affecting \`Assignee\`"""
input AssigneeInput {
  userId: UUID!
  taskId: UUID!
  createdAt: Datetime
  updatedAt: Datetime
  deletedAt: Datetime
}

"""The output of our create \`Column\` mutation."""
type CreateColumnPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Column\` that was created by this mutation."""
  column: Column

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Column\`. May be used by Relay 1."""
  columnEdge(
    """The method to use when ordering \`Column\`."""
    orderBy: [ColumnOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ColumnEdge
}

"""All input for the create \`Column\` mutation."""
input CreateColumnInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Column\` to be created by this mutation."""
  column: ColumnInput!
}

"""An input for mutations affecting \`Column\`"""
input ColumnInput {
  rowId: UUID
  title: String!
  projectId: UUID!
  createdAt: Datetime
  updatedAt: Datetime
  index: String!
  icon: String
  isDone: Boolean
}

"""The output of our create \`Emoji\` mutation."""
type CreateEmojiPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Emoji\` that was created by this mutation."""
  emoji: Emoji

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Emoji\`. May be used by Relay 1."""
  emojiEdge(
    """The method to use when ordering \`Emoji\`."""
    orderBy: [EmojiOrderBy!]! = [PRIMARY_KEY_ASC]
  ): EmojiEdge
}

"""All input for the create \`Emoji\` mutation."""
input CreateEmojiInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Emoji\` to be created by this mutation."""
  emoji: EmojiInput!
}

"""An input for mutations affecting \`Emoji\`"""
input EmojiInput {
  rowId: UUID
  emoji: String
  postId: UUID!
  userId: UUID!
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our create \`Label\` mutation."""
type CreateLabelPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Label\` that was created by this mutation."""
  label: Label

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Label\`. May be used by Relay 1."""
  labelEdge(
    """The method to use when ordering \`Label\`."""
    orderBy: [LabelOrderBy!]! = [PRIMARY_KEY_ASC]
  ): LabelEdge
}

"""All input for the create \`Label\` mutation."""
input CreateLabelInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Label\` to be created by this mutation."""
  label: LabelInput!
}

"""An input for mutations affecting \`Label\`"""
input LabelInput {
  rowId: UUID
  name: String!
  color: String!
  projectId: UUID
  createdAt: Datetime
  updatedAt: Datetime
  icon: String
  organizationId: String
}

"""The output of our create \`NotificationPreference\` mutation."""
type CreateNotificationPreferencePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`NotificationPreference\` that was created by this mutation."""
  notificationPreference: NotificationPreference

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`NotificationPreference\`. May be used by Relay 1."""
  notificationPreferenceEdge(
    """The method to use when ordering \`NotificationPreference\`."""
    orderBy: [NotificationPreferenceOrderBy!]! = [PRIMARY_KEY_ASC]
  ): NotificationPreferenceEdge
}

"""All input for the create \`NotificationPreference\` mutation."""
input CreateNotificationPreferenceInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`NotificationPreference\` to be created by this mutation."""
  notificationPreference: NotificationPreferenceInput!
}

"""An input for mutations affecting \`NotificationPreference\`"""
input NotificationPreferenceInput {
  rowId: UUID
  userId: UUID!
  emailTaskAssigned: Boolean
  createdAt: Datetime
  updatedAt: Datetime
  taskAssignedCadence: String
  emailTaskComment: Boolean
  emailTaskMention: Boolean
  emailTaskMoved: Boolean
}

"""The output of our create \`Post\` mutation."""
type CreatePostPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Post\` that was created by this mutation."""
  post: Post

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Post\`. May be used by Relay 1."""
  postEdge(
    """The method to use when ordering \`Post\`."""
    orderBy: [PostOrderBy!]! = [PRIMARY_KEY_ASC]
  ): PostEdge
}

"""All input for the create \`Post\` mutation."""
input CreatePostInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Post\` to be created by this mutation."""
  post: PostInput!
}

"""An input for mutations affecting \`Post\`"""
input PostInput {
  rowId: UUID
  title: String
  description: String
  authorId: UUID
  taskId: UUID!
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our create \`Project\` mutation."""
type CreateProjectPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Project\` that was created by this mutation."""
  project: Project

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Project\`. May be used by Relay 1."""
  projectEdge(
    """The method to use when ordering \`Project\`."""
    orderBy: [ProjectOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectEdge
}

"""All input for the create \`Project\` mutation."""
input CreateProjectInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Project\` to be created by this mutation."""
  project: ProjectInput!
}

"""An input for mutations affecting \`Project\`"""
input ProjectInput {
  rowId: UUID
  name: String!
  description: String
  prefix: String
  organizationId: String!
  createdAt: Datetime
  updatedAt: Datetime
  projectColumnId: UUID!
  slug: String!
  columnIndex: String!
  isPublic: Boolean
  nextTaskNumber: Int
  color: String
  image: String
  background: JSON
  imageLqip: String
}

"""The output of our create \`ProjectColumn\` mutation."""
type CreateProjectColumnPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`ProjectColumn\` that was created by this mutation."""
  projectColumn: ProjectColumn

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`ProjectColumn\`. May be used by Relay 1."""
  projectColumnEdge(
    """The method to use when ordering \`ProjectColumn\`."""
    orderBy: [ProjectColumnOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectColumnEdge
}

"""All input for the create \`ProjectColumn\` mutation."""
input CreateProjectColumnInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`ProjectColumn\` to be created by this mutation."""
  projectColumn: ProjectColumnInput!
}

"""An input for mutations affecting \`ProjectColumn\`"""
input ProjectColumnInput {
  rowId: UUID
  icon: String
  title: String!
  organizationId: String!
  index: String!
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our create \`ProjectLink\` mutation."""
type CreateProjectLinkPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`ProjectLink\` that was created by this mutation."""
  projectLink: ProjectLink

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`ProjectLink\`. May be used by Relay 1."""
  projectLinkEdge(
    """The method to use when ordering \`ProjectLink\`."""
    orderBy: [ProjectLinkOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectLinkEdge
}

"""All input for the create \`ProjectLink\` mutation."""
input CreateProjectLinkInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`ProjectLink\` to be created by this mutation."""
  projectLink: ProjectLinkInput!
}

"""An input for mutations affecting \`ProjectLink\`"""
input ProjectLinkInput {
  rowId: UUID
  projectId: UUID!
  url: String!
  title: String
  order: Int
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our create \`Task\` mutation."""
type CreateTaskPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Task\` that was created by this mutation."""
  task: Task

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Task\`. May be used by Relay 1."""
  taskEdge(
    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!]! = [PRIMARY_KEY_ASC]
  ): TaskEdge
}

"""All input for the create \`Task\` mutation."""
input CreateTaskInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`Task\` to be created by this mutation."""
  task: TaskInput!
}

"""An input for mutations affecting \`Task\`"""
input TaskInput {
  rowId: UUID
  content: String!
  description: String!
  priority: String
  authorId: UUID
  columnId: UUID!
  dueDate: Datetime
  createdAt: Datetime
  updatedAt: Datetime
  columnIndex: String!
  projectId: UUID!
  dueHasTime: Boolean
}

"""The output of our create \`TaskLabel\` mutation."""
type CreateTaskLabelPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`TaskLabel\` that was created by this mutation."""
  taskLabel: TaskLabel

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`TaskLabel\`. May be used by Relay 1."""
  taskLabelEdge(
    """The method to use when ordering \`TaskLabel\`."""
    orderBy: [TaskLabelOrderBy!]! = [PRIMARY_KEY_ASC]
  ): TaskLabelEdge
}

"""All input for the create \`TaskLabel\` mutation."""
input CreateTaskLabelInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`TaskLabel\` to be created by this mutation."""
  taskLabel: TaskLabelInput!
}

"""An input for mutations affecting \`TaskLabel\`"""
input TaskLabelInput {
  taskId: UUID!
  labelId: UUID!
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our create \`User\` mutation."""
type CreateUserPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`User\` that was created by this mutation."""
  user: User

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`User\`. May be used by Relay 1."""
  userEdge(
    """The method to use when ordering \`User\`."""
    orderBy: [UserOrderBy!]! = [PRIMARY_KEY_ASC]
  ): UserEdge
}

"""All input for the create \`User\` mutation."""
input CreateUserInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`User\` to be created by this mutation."""
  user: UserInput!
}

"""An input for mutations affecting \`User\`"""
input UserInput {
  rowId: UUID
  identityProviderId: UUID!
  name: String!
  avatarUrl: String
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our create \`UserPreference\` mutation."""
type CreateUserPreferencePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`UserPreference\` that was created by this mutation."""
  userPreference: UserPreference

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`UserPreference\`. May be used by Relay 1."""
  userPreferenceEdge(
    """The method to use when ordering \`UserPreference\`."""
    orderBy: [UserPreferenceOrderBy!]! = [PRIMARY_KEY_ASC]
  ): UserPreferenceEdge
}

"""All input for the create \`UserPreference\` mutation."""
input CreateUserPreferenceInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String

  """The \`UserPreference\` to be created by this mutation."""
  userPreference: UserPreferenceInput!
}

"""An input for mutations affecting \`UserPreference\`"""
input UserPreferenceInput {
  rowId: UUID
  userId: UUID!
  projectId: UUID!
  hiddenColumnIds: [String]
  createdAt: Datetime
  updatedAt: Datetime
  viewMode: String
  pinOrder: Int
}

"""The output of our update \`Column\` mutation."""
type UpdateColumnPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Column\` that was updated by this mutation."""
  column: Column

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Column\`. May be used by Relay 1."""
  columnEdge(
    """The method to use when ordering \`Column\`."""
    orderBy: [ColumnOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ColumnEdge
}

"""All input for the \`updateColumn\` mutation."""
input UpdateColumnInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Column\` being updated.
  """
  patch: ColumnPatch!
}

"""
Represents an update to a \`Column\`. Fields that are set will be updated.
"""
input ColumnPatch {
  title: String
  createdAt: Datetime
  updatedAt: Datetime
  index: String
  icon: String
  isDone: Boolean
}

"""The output of our update \`Emoji\` mutation."""
type UpdateEmojiPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Emoji\` that was updated by this mutation."""
  emoji: Emoji

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Emoji\`. May be used by Relay 1."""
  emojiEdge(
    """The method to use when ordering \`Emoji\`."""
    orderBy: [EmojiOrderBy!]! = [PRIMARY_KEY_ASC]
  ): EmojiEdge
}

"""All input for the \`updateEmoji\` mutation."""
input UpdateEmojiInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Emoji\` being updated.
  """
  patch: EmojiPatch!
}

"""
Represents an update to a \`Emoji\`. Fields that are set will be updated.
"""
input EmojiPatch {
  emoji: String
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our update \`Label\` mutation."""
type UpdateLabelPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Label\` that was updated by this mutation."""
  label: Label

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Label\`. May be used by Relay 1."""
  labelEdge(
    """The method to use when ordering \`Label\`."""
    orderBy: [LabelOrderBy!]! = [PRIMARY_KEY_ASC]
  ): LabelEdge
}

"""All input for the \`updateLabel\` mutation."""
input UpdateLabelInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Label\` being updated.
  """
  patch: LabelPatch!
}

"""
Represents an update to a \`Label\`. Fields that are set will be updated.
"""
input LabelPatch {
  name: String
  color: String
  createdAt: Datetime
  updatedAt: Datetime
  icon: String
}

"""The output of our update \`NotificationPreference\` mutation."""
type UpdateNotificationPreferencePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`NotificationPreference\` that was updated by this mutation."""
  notificationPreference: NotificationPreference

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`NotificationPreference\`. May be used by Relay 1."""
  notificationPreferenceEdge(
    """The method to use when ordering \`NotificationPreference\`."""
    orderBy: [NotificationPreferenceOrderBy!]! = [PRIMARY_KEY_ASC]
  ): NotificationPreferenceEdge
}

"""All input for the \`updateNotificationPreference\` mutation."""
input UpdateNotificationPreferenceInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`NotificationPreference\` being updated.
  """
  patch: NotificationPreferencePatch!
}

"""
Represents an update to a \`NotificationPreference\`. Fields that are set will be updated.
"""
input NotificationPreferencePatch {
  emailTaskAssigned: Boolean
  createdAt: Datetime
  updatedAt: Datetime
  taskAssignedCadence: String
  emailTaskComment: Boolean
  emailTaskMention: Boolean
  emailTaskMoved: Boolean
}

"""The output of our update \`Post\` mutation."""
type UpdatePostPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Post\` that was updated by this mutation."""
  post: Post

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Post\`. May be used by Relay 1."""
  postEdge(
    """The method to use when ordering \`Post\`."""
    orderBy: [PostOrderBy!]! = [PRIMARY_KEY_ASC]
  ): PostEdge
}

"""All input for the \`updatePost\` mutation."""
input UpdatePostInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Post\` being updated.
  """
  patch: PostPatch!
}

"""Represents an update to a \`Post\`. Fields that are set will be updated."""
input PostPatch {
  title: String
  description: String
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our update \`Project\` mutation."""
type UpdateProjectPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Project\` that was updated by this mutation."""
  project: Project

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Project\`. May be used by Relay 1."""
  projectEdge(
    """The method to use when ordering \`Project\`."""
    orderBy: [ProjectOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectEdge
}

"""All input for the \`updateProject\` mutation."""
input UpdateProjectInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Project\` being updated.
  """
  patch: ProjectPatch!
}

"""
Represents an update to a \`Project\`. Fields that are set will be updated.
"""
input ProjectPatch {
  name: String
  description: String
  prefix: String
  createdAt: Datetime
  updatedAt: Datetime
  projectColumnId: UUID
  slug: String
  columnIndex: String
  isPublic: Boolean
  nextTaskNumber: Int
  color: String
  image: String
  background: JSON
  imageLqip: String
}

"""The output of our update \`ProjectColumn\` mutation."""
type UpdateProjectColumnPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`ProjectColumn\` that was updated by this mutation."""
  projectColumn: ProjectColumn

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`ProjectColumn\`. May be used by Relay 1."""
  projectColumnEdge(
    """The method to use when ordering \`ProjectColumn\`."""
    orderBy: [ProjectColumnOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectColumnEdge
}

"""All input for the \`updateProjectColumn\` mutation."""
input UpdateProjectColumnInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`ProjectColumn\` being updated.
  """
  patch: ProjectColumnPatch!
}

"""
Represents an update to a \`ProjectColumn\`. Fields that are set will be updated.
"""
input ProjectColumnPatch {
  icon: String
  title: String
  index: String
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our update \`ProjectLink\` mutation."""
type UpdateProjectLinkPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`ProjectLink\` that was updated by this mutation."""
  projectLink: ProjectLink

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`ProjectLink\`. May be used by Relay 1."""
  projectLinkEdge(
    """The method to use when ordering \`ProjectLink\`."""
    orderBy: [ProjectLinkOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectLinkEdge
}

"""All input for the \`updateProjectLink\` mutation."""
input UpdateProjectLinkInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`ProjectLink\` being updated.
  """
  patch: ProjectLinkPatch!
}

"""
Represents an update to a \`ProjectLink\`. Fields that are set will be updated.
"""
input ProjectLinkPatch {
  url: String
  title: String
  order: Int
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our update \`Setting\` mutation."""
type UpdateSettingPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Setting\` that was updated by this mutation."""
  setting: Setting

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Setting\`. May be used by Relay 1."""
  settingEdge(
    """The method to use when ordering \`Setting\`."""
    orderBy: [SettingOrderBy!]! = [PRIMARY_KEY_ASC]
  ): SettingEdge
}

"""All input for the \`updateSetting\` mutation."""
input UpdateSettingInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Setting\` being updated.
  """
  patch: SettingPatch!
}

"""
Represents an update to a \`Setting\`. Fields that are set will be updated.
"""
input SettingPatch {
  createdAt: Datetime
  updatedAt: Datetime
  viewMode: String
}

"""The output of our update \`Task\` mutation."""
type UpdateTaskPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Task\` that was updated by this mutation."""
  task: Task

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Task\`. May be used by Relay 1."""
  taskEdge(
    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!]! = [PRIMARY_KEY_ASC]
  ): TaskEdge
}

"""All input for the \`updateTask\` mutation."""
input UpdateTaskInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`Task\` being updated.
  """
  patch: TaskPatch!
}

"""Represents an update to a \`Task\`. Fields that are set will be updated."""
input TaskPatch {
  content: String
  description: String
  priority: String
  columnId: UUID
  dueDate: Datetime
  createdAt: Datetime
  updatedAt: Datetime
  columnIndex: String
  dueHasTime: Boolean
}

"""The output of our update \`User\` mutation."""
type UpdateUserPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`User\` that was updated by this mutation."""
  user: User

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`User\`. May be used by Relay 1."""
  userEdge(
    """The method to use when ordering \`User\`."""
    orderBy: [UserOrderBy!]! = [PRIMARY_KEY_ASC]
  ): UserEdge
}

"""All input for the \`updateUser\` mutation."""
input UpdateUserInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`User\` being updated.
  """
  patch: UserPatch!
}

"""Represents an update to a \`User\`. Fields that are set will be updated."""
input UserPatch {
  name: String
  avatarUrl: String
  createdAt: Datetime
  updatedAt: Datetime
}

"""The output of our update \`UserPreference\` mutation."""
type UpdateUserPreferencePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`UserPreference\` that was updated by this mutation."""
  userPreference: UserPreference

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`UserPreference\`. May be used by Relay 1."""
  userPreferenceEdge(
    """The method to use when ordering \`UserPreference\`."""
    orderBy: [UserPreferenceOrderBy!]! = [PRIMARY_KEY_ASC]
  ): UserPreferenceEdge
}

"""All input for the \`updateUserPreference\` mutation."""
input UpdateUserPreferenceInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!

  """
  An object where the defined keys will be set on the \`UserPreference\` being updated.
  """
  patch: UserPreferencePatch!
}

"""
Represents an update to a \`UserPreference\`. Fields that are set will be updated.
"""
input UserPreferencePatch {
  hiddenColumnIds: [String]
  createdAt: Datetime
  updatedAt: Datetime
  viewMode: String
  pinOrder: Int
}

"""The output of our delete \`Assignee\` mutation."""
type DeleteAssigneePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Assignee\` that was deleted by this mutation."""
  assignee: Assignee
  deletedAssigneeId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Assignee\`. May be used by Relay 1."""
  assigneeEdge(
    """The method to use when ordering \`Assignee\`."""
    orderBy: [AssigneeOrderBy!]! = [PRIMARY_KEY_ASC]
  ): AssigneeEdge
}

"""All input for the \`deleteAssignee\` mutation."""
input DeleteAssigneeInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  taskId: UUID!
  userId: UUID!
}

"""The output of our delete \`Column\` mutation."""
type DeleteColumnPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Column\` that was deleted by this mutation."""
  column: Column
  deletedColumnId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Column\`. May be used by Relay 1."""
  columnEdge(
    """The method to use when ordering \`Column\`."""
    orderBy: [ColumnOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ColumnEdge
}

"""All input for the \`deleteColumn\` mutation."""
input DeleteColumnInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`Emoji\` mutation."""
type DeleteEmojiPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Emoji\` that was deleted by this mutation."""
  emoji: Emoji
  deletedEmojiId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Emoji\`. May be used by Relay 1."""
  emojiEdge(
    """The method to use when ordering \`Emoji\`."""
    orderBy: [EmojiOrderBy!]! = [PRIMARY_KEY_ASC]
  ): EmojiEdge
}

"""All input for the \`deleteEmoji\` mutation."""
input DeleteEmojiInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`Label\` mutation."""
type DeleteLabelPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Label\` that was deleted by this mutation."""
  label: Label
  deletedLabelId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Label\`. May be used by Relay 1."""
  labelEdge(
    """The method to use when ordering \`Label\`."""
    orderBy: [LabelOrderBy!]! = [PRIMARY_KEY_ASC]
  ): LabelEdge
}

"""All input for the \`deleteLabel\` mutation."""
input DeleteLabelInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`NotificationPreference\` mutation."""
type DeleteNotificationPreferencePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`NotificationPreference\` that was deleted by this mutation."""
  notificationPreference: NotificationPreference
  deletedNotificationPreferenceId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`NotificationPreference\`. May be used by Relay 1."""
  notificationPreferenceEdge(
    """The method to use when ordering \`NotificationPreference\`."""
    orderBy: [NotificationPreferenceOrderBy!]! = [PRIMARY_KEY_ASC]
  ): NotificationPreferenceEdge
}

"""All input for the \`deleteNotificationPreference\` mutation."""
input DeleteNotificationPreferenceInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`Post\` mutation."""
type DeletePostPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Post\` that was deleted by this mutation."""
  post: Post
  deletedPostId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Post\`. May be used by Relay 1."""
  postEdge(
    """The method to use when ordering \`Post\`."""
    orderBy: [PostOrderBy!]! = [PRIMARY_KEY_ASC]
  ): PostEdge
}

"""All input for the \`deletePost\` mutation."""
input DeletePostInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`Project\` mutation."""
type DeleteProjectPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Project\` that was deleted by this mutation."""
  project: Project
  deletedProjectId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Project\`. May be used by Relay 1."""
  projectEdge(
    """The method to use when ordering \`Project\`."""
    orderBy: [ProjectOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectEdge
}

"""All input for the \`deleteProject\` mutation."""
input DeleteProjectInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`ProjectColumn\` mutation."""
type DeleteProjectColumnPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`ProjectColumn\` that was deleted by this mutation."""
  projectColumn: ProjectColumn
  deletedProjectColumnId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`ProjectColumn\`. May be used by Relay 1."""
  projectColumnEdge(
    """The method to use when ordering \`ProjectColumn\`."""
    orderBy: [ProjectColumnOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectColumnEdge
}

"""All input for the \`deleteProjectColumn\` mutation."""
input DeleteProjectColumnInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`ProjectLink\` mutation."""
type DeleteProjectLinkPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`ProjectLink\` that was deleted by this mutation."""
  projectLink: ProjectLink
  deletedProjectLinkId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`ProjectLink\`. May be used by Relay 1."""
  projectLinkEdge(
    """The method to use when ordering \`ProjectLink\`."""
    orderBy: [ProjectLinkOrderBy!]! = [PRIMARY_KEY_ASC]
  ): ProjectLinkEdge
}

"""All input for the \`deleteProjectLink\` mutation."""
input DeleteProjectLinkInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`Task\` mutation."""
type DeleteTaskPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`Task\` that was deleted by this mutation."""
  task: Task
  deletedTaskId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`Task\`. May be used by Relay 1."""
  taskEdge(
    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!]! = [PRIMARY_KEY_ASC]
  ): TaskEdge
}

"""All input for the \`deleteTask\` mutation."""
input DeleteTaskInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`TaskLabel\` mutation."""
type DeleteTaskLabelPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`TaskLabel\` that was deleted by this mutation."""
  taskLabel: TaskLabel
  deletedTaskLabelId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`TaskLabel\`. May be used by Relay 1."""
  taskLabelEdge(
    """The method to use when ordering \`TaskLabel\`."""
    orderBy: [TaskLabelOrderBy!]! = [PRIMARY_KEY_ASC]
  ): TaskLabelEdge
}

"""All input for the \`deleteTaskLabel\` mutation."""
input DeleteTaskLabelInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  taskId: UUID!
  labelId: UUID!
}

"""The output of our delete \`User\` mutation."""
type DeleteUserPayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`User\` that was deleted by this mutation."""
  user: User
  deletedUserId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`User\`. May be used by Relay 1."""
  userEdge(
    """The method to use when ordering \`User\`."""
    orderBy: [UserOrderBy!]! = [PRIMARY_KEY_ASC]
  ): UserEdge
}

"""All input for the \`deleteUser\` mutation."""
input DeleteUserInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The output of our delete \`UserPreference\` mutation."""
type DeleteUserPreferencePayload {
  """
  The exact same \`clientMutationId\` that was provided in the mutation input,
  unchanged and unused. May be used by a client to track mutations.
  """
  clientMutationId: String

  """The \`UserPreference\` that was deleted by this mutation."""
  userPreference: UserPreference
  deletedUserPreferenceId: ID

  """
  Our root query field type. Allows us to run any query from our mutation payload.
  """
  query: Query

  """An edge for our \`UserPreference\`. May be used by Relay 1."""
  userPreferenceEdge(
    """The method to use when ordering \`UserPreference\`."""
    orderBy: [UserPreferenceOrderBy!]! = [PRIMARY_KEY_ASC]
  ): UserPreferenceEdge
}

"""All input for the \`deleteUserPreference\` mutation."""
input DeleteUserPreferenceInput {
  """
  An arbitrary string value with no semantic meaning. Will be included in the
  payload verbatim. May be used to track mutations by the client.
  """
  clientMutationId: String
  rowId: UUID!
}

"""The currently authenticated user."""
type Observer {
  rowId: UUID!
  identityProviderId: UUID!
  name: String!
  email: String!
}

"""
Input for moving a task to a column in another project (same workspace).
"""
input MoveTaskInput {
  """The task to move."""
  taskId: UUID!

  """The destination project."""
  projectId: UUID!

  """A column belonging to the destination project."""
  columnId: UUID!
}

"""Result of a moveTask mutation."""
type MoveTaskPayload {
  """The moved task's id."""
  taskId: UUID

  """The task's newly assigned number in the destination project."""
  number: Int

  """The destination project id."""
  projectId: UUID

  """The destination column id."""
  columnId: UUID

  """The task's new fractional index within the destination column."""
  columnIndex: String
}

"""The user a request acts as."""
type Viewer {
  """The user's id."""
  rowId: UUID!

  """The user's display name."""
  name: String!
}

"""A workspace the request can act in."""
type ViewerWorkspace {
  """The workspace (organization) id."""
  id: String!

  """The workspace's URL slug, when known."""
  slug: String

  """The workspace's display name, when known."""
  name: String
}

"""A webhook endpoint, without its signing secret."""
type WebhookEndpointInfo {
  id: UUID
  url: String
  eventTypes: [String!]
  enabled: Boolean
  createdAt: String
}

"""
Create result. The secret is shown only here and on rotate; store it now.
"""
type CreateWebhookEndpointPayload {
  id: UUID
  url: String
  enabled: Boolean
  secret: String
}

"""Rotate result. The new secret is shown only here."""
type RotateWebhookEndpointSecretPayload {
  id: UUID
  secret: String
}

type DeleteWebhookEndpointPayload {
  id: UUID
  deleted: Boolean
}

input CreateWebhookEndpointInput {
  """Owning workspace (organization id)."""
  organizationId: String!

  """Destination URL (must be a public http(s) host)."""
  url: String!

  """Optional event-type whitelist; omit for all events."""
  eventTypes: [String!]
}

input RotateWebhookEndpointSecretInput {
  id: UUID!
}

input SetWebhookEndpointEnabledInput {
  id: UUID!
  enabled: Boolean!
}

input DeleteWebhookEndpointInput {
  id: UUID!
}

"""Create result. The token plaintext is shown only here; store it now."""
type CreateApiTokenPayload {
  id: UUID
  name: String

  """The token plaintext (runa_...). Never retrievable again."""
  token: String
}

type RevokeApiTokenPayload {
  id: UUID
  revoked: Boolean
}

"""A token's metadata, without the secret."""
type ApiTokenInfo {
  id: UUID
  name: String
  scopes: [String!]
  createdAt: String
  lastUsedAt: String
  revoked: Boolean
}

input CreateApiTokenInput {
  """Owning workspace (organization id)."""
  organizationId: String!

  """Human label for the token."""
  name: String!

  """Granted scopes (e.g. ["task:read"])."""
  scopes: [String!]!
}

input RevokeApiTokenInput {
  id: UUID!
}

"""A first-party product connected to a project."""
type ProjectProductGrant {
  id: UUID

  """Product id, e.g. halcyon."""
  product: String

  """Product display name."""
  productName: String

  """Column the product files its tasks in."""
  columnTitle: String
  createdAt: String
}

type RevokeProductProjectGrantPayload {
  id: UUID
  revoked: Boolean
}

input RevokeProductProjectGrantInput {
  id: UUID!
}

"""A project's calendar feed status, without the secret feed URL."""
type CalendarFeedStatus {
  projectId: UUID

  """Whether a live feed URL currently exists for the project."""
  enabled: Boolean
  createdAt: String
  lastUsedAt: String
}

"""
Create result. The feed URL contains the secret and is shown only here.
"""
type CreateCalendarFeedTokenPayload {
  projectId: UUID
  url: String
}

type RevokeCalendarFeedTokenPayload {
  projectId: UUID
  revoked: Boolean
}

input CreateCalendarFeedTokenInput {
  projectId: UUID!
}

input RevokeCalendarFeedTokenInput {
  projectId: UUID!
}

"""Your personal calendar feed status, without the secret feed URL."""
type MyCalendarFeedStatus {
  """Whether a live personal feed URL currently exists in this workspace."""
  enabled: Boolean
  createdAt: String
  lastUsedAt: String
}

"""
Create result. The feed URL contains the secret and is shown only here.
"""
type CreateMyCalendarFeedTokenPayload {
  url: String
}

type RevokeMyCalendarFeedTokenPayload {
  revoked: Boolean
}

input MyCalendarFeedInput {
  organizationId: String!
}

"""Cached link preview metadata for a URL."""
type LinkPreview {
  """The requested URL."""
  url: String

  """Either ok, or error for a cached failure."""
  status: String

  """Page title (OpenGraph or document title), if any."""
  title: String

  """Page description (OpenGraph), if any."""
  description: String

  """OpenGraph image URL, if any."""
  imageUrl: String

  """Favicon as a size-capped data URI, if fetched."""
  faviconDataUri: String
}

"""The root query type which gives access points into the data universe."""
type Query implements Node {
  """
  Exposes the root query type nested one level down. This is helpful for Relay 1
  which can only query top level fields if they are in a particular form.
  """
  query: Query!

  """
  The root query type must be a \`Node\` to work well with Relay 1 mutations. This just resolves to \`query\`.
  """
  id: ID!

  """Fetches an object given its globally unique \`ID\`."""
  node(
    """The globally unique \`ID\`."""
    id: ID!
  ): Node

  """Get a single \`Assignee\`."""
  assignee(taskId: UUID!, userId: UUID!): Assignee

  """Get a single \`Assignee\`."""
  assigneeByTaskIdAndUserId(taskId: UUID!, userId: UUID!): Assignee

  """Get a single \`Attachment\`."""
  attachment(rowId: UUID!): Attachment

  """Get a single \`Column\`."""
  column(rowId: UUID!): Column

  """Get a single \`Emoji\`."""
  emoji(rowId: UUID!): Emoji

  """Get a single \`Label\`."""
  label(rowId: UUID!): Label

  """Get a single \`NotificationPreference\`."""
  notificationPreference(rowId: UUID!): NotificationPreference

  """Get a single \`NotificationPreference\`."""
  notificationPreferenceByUserId(userId: UUID!): NotificationPreference

  """Get a single \`Post\`."""
  post(rowId: UUID!): Post

  """Get a single \`Project\`."""
  project(rowId: UUID!): Project

  """Get a single \`Project\`."""
  projectBySlugAndOrganizationId(slug: String!, organizationId: String!): Project

  """Get a single \`ProjectColumn\`."""
  projectColumn(rowId: UUID!): ProjectColumn

  """Get a single \`ProjectLabel\`."""
  projectLabel(rowId: UUID!): ProjectLabel

  """Get a single \`ProjectLink\`."""
  projectLink(rowId: UUID!): ProjectLink

  """Get a single \`ProjectProjectLabel\`."""
  projectProjectLabel(projectId: UUID!, projectLabelId: UUID!): ProjectProjectLabel

  """Get a single \`Setting\`."""
  setting(rowId: UUID!): Setting

  """Get a single \`Setting\`."""
  settingByOrganizationId(organizationId: String!): Setting

  """Get a single \`Task\`."""
  task(rowId: UUID!): Task

  """Get a single \`Task\`."""
  taskByProjectIdAndNumber(projectId: UUID!, number: Int!): Task

  """Get a single \`TaskLabel\`."""
  taskLabel(taskId: UUID!, labelId: UUID!): TaskLabel

  """Get a single \`TaskLabel\`."""
  taskLabelByTaskIdAndLabelId(taskId: UUID!, labelId: UUID!): TaskLabel

  """Get a single \`User\`."""
  user(rowId: UUID!): User

  """Get a single \`User\`."""
  userByEmail(email: String!): User

  """Get a single \`User\`."""
  userByIdentityProviderId(identityProviderId: UUID!): User

  """Get a single \`UserPreference\`."""
  userPreference(rowId: UUID!): UserPreference

  """Get a single \`UserPreference\`."""
  userPreferenceByUserIdAndProjectId(userId: UUID!, projectId: UUID!): UserPreference

  """Reads a single \`Assignee\` using its globally unique \`ID\`."""
  assigneeById(
    """The globally unique \`ID\` to be used in selecting a single \`Assignee\`."""
    id: ID!
  ): Assignee

  """Reads a single \`Attachment\` using its globally unique \`ID\`."""
  attachmentById(
    """
    The globally unique \`ID\` to be used in selecting a single \`Attachment\`.
    """
    id: ID!
  ): Attachment

  """Reads a single \`Column\` using its globally unique \`ID\`."""
  columnById(
    """The globally unique \`ID\` to be used in selecting a single \`Column\`."""
    id: ID!
  ): Column

  """Reads a single \`Emoji\` using its globally unique \`ID\`."""
  emojiById(
    """The globally unique \`ID\` to be used in selecting a single \`Emoji\`."""
    id: ID!
  ): Emoji

  """Reads a single \`Label\` using its globally unique \`ID\`."""
  labelById(
    """The globally unique \`ID\` to be used in selecting a single \`Label\`."""
    id: ID!
  ): Label

  """Reads a single \`LinkUnfurl\` using its globally unique \`ID\`."""
  linkUnfurlById(
    """
    The globally unique \`ID\` to be used in selecting a single \`LinkUnfurl\`.
    """
    id: ID!
  ): LinkUnfurl

  """
  Reads a single \`NotificationPreference\` using its globally unique \`ID\`.
  """
  notificationPreferenceById(
    """
    The globally unique \`ID\` to be used in selecting a single \`NotificationPreference\`.
    """
    id: ID!
  ): NotificationPreference

  """Reads a single \`Post\` using its globally unique \`ID\`."""
  postById(
    """The globally unique \`ID\` to be used in selecting a single \`Post\`."""
    id: ID!
  ): Post

  """Reads a single \`Project\` using its globally unique \`ID\`."""
  projectById(
    """The globally unique \`ID\` to be used in selecting a single \`Project\`."""
    id: ID!
  ): Project

  """Reads a single \`ProjectColumn\` using its globally unique \`ID\`."""
  projectColumnById(
    """
    The globally unique \`ID\` to be used in selecting a single \`ProjectColumn\`.
    """
    id: ID!
  ): ProjectColumn

  """Reads a single \`ProjectLabel\` using its globally unique \`ID\`."""
  projectLabelById(
    """
    The globally unique \`ID\` to be used in selecting a single \`ProjectLabel\`.
    """
    id: ID!
  ): ProjectLabel

  """Reads a single \`ProjectLink\` using its globally unique \`ID\`."""
  projectLinkById(
    """
    The globally unique \`ID\` to be used in selecting a single \`ProjectLink\`.
    """
    id: ID!
  ): ProjectLink

  """Reads a single \`ProjectProjectLabel\` using its globally unique \`ID\`."""
  projectProjectLabelById(
    """
    The globally unique \`ID\` to be used in selecting a single \`ProjectProjectLabel\`.
    """
    id: ID!
  ): ProjectProjectLabel

  """Reads a single \`Setting\` using its globally unique \`ID\`."""
  settingById(
    """The globally unique \`ID\` to be used in selecting a single \`Setting\`."""
    id: ID!
  ): Setting

  """Reads a single \`Task\` using its globally unique \`ID\`."""
  taskById(
    """The globally unique \`ID\` to be used in selecting a single \`Task\`."""
    id: ID!
  ): Task

  """Reads a single \`TaskLabel\` using its globally unique \`ID\`."""
  taskLabelById(
    """The globally unique \`ID\` to be used in selecting a single \`TaskLabel\`."""
    id: ID!
  ): TaskLabel

  """Reads a single \`User\` using its globally unique \`ID\`."""
  userById(
    """The globally unique \`ID\` to be used in selecting a single \`User\`."""
    id: ID!
  ): User

  """Reads a single \`UserPreference\` using its globally unique \`ID\`."""
  userPreferenceById(
    """
    The globally unique \`ID\` to be used in selecting a single \`UserPreference\`.
    """
    id: ID!
  ): UserPreference

  """Reads and enables pagination through a set of \`Assignee\`."""
  assignees(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AssigneeCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AssigneeFilter

    """The method to use when ordering \`Assignee\`."""
    orderBy: [AssigneeOrderBy!] = [PRIMARY_KEY_ASC]
  ): AssigneeConnection

  """Reads and enables pagination through a set of \`Attachment\`."""
  attachments(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: AttachmentCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: AttachmentFilter

    """The method to use when ordering \`Attachment\`."""
    orderBy: [AttachmentOrderBy!] = [PRIMARY_KEY_ASC]
  ): AttachmentConnection

  """Reads and enables pagination through a set of \`Column\`."""
  columns(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ColumnCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ColumnFilter

    """The method to use when ordering \`Column\`."""
    orderBy: [ColumnOrderBy!] = [PRIMARY_KEY_ASC]
  ): ColumnConnection

  """Reads and enables pagination through a set of \`Emoji\`."""
  emojis(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: EmojiCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: EmojiFilter

    """The method to use when ordering \`Emoji\`."""
    orderBy: [EmojiOrderBy!] = [PRIMARY_KEY_ASC]
  ): EmojiConnection

  """Reads and enables pagination through a set of \`Label\`."""
  labels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: LabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: LabelFilter

    """The method to use when ordering \`Label\`."""
    orderBy: [LabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): LabelConnection

  """
  Reads and enables pagination through a set of \`NotificationPreference\`.
  """
  notificationPreferences(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: NotificationPreferenceCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: NotificationPreferenceFilter

    """The method to use when ordering \`NotificationPreference\`."""
    orderBy: [NotificationPreferenceOrderBy!] = [PRIMARY_KEY_ASC]
  ): NotificationPreferenceConnection

  """Reads and enables pagination through a set of \`Post\`."""
  posts(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: PostCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: PostFilter

    """The method to use when ordering \`Post\`."""
    orderBy: [PostOrderBy!] = [PRIMARY_KEY_ASC]
  ): PostConnection

  """Reads and enables pagination through a set of \`Project\`."""
  projects(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectFilter

    """The method to use when ordering \`Project\`."""
    orderBy: [ProjectOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectConnection

  """Reads and enables pagination through a set of \`ProjectColumn\`."""
  projectColumns(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectColumnCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectColumnFilter

    """The method to use when ordering \`ProjectColumn\`."""
    orderBy: [ProjectColumnOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectColumnConnection

  """Reads and enables pagination through a set of \`ProjectLabel\`."""
  projectLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectLabelFilter

    """The method to use when ordering \`ProjectLabel\`."""
    orderBy: [ProjectLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectLabelConnection

  """Reads and enables pagination through a set of \`ProjectLink\`."""
  projectLinks(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectLinkCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectLinkFilter

    """The method to use when ordering \`ProjectLink\`."""
    orderBy: [ProjectLinkOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectLinkConnection

  """Reads and enables pagination through a set of \`ProjectProjectLabel\`."""
  projectProjectLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: ProjectProjectLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: ProjectProjectLabelFilter

    """The method to use when ordering \`ProjectProjectLabel\`."""
    orderBy: [ProjectProjectLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): ProjectProjectLabelConnection

  """Reads and enables pagination through a set of \`Setting\`."""
  settings(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: SettingCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: SettingFilter

    """The method to use when ordering \`Setting\`."""
    orderBy: [SettingOrderBy!] = [PRIMARY_KEY_ASC]
  ): SettingConnection

  """Reads and enables pagination through a set of \`Task\`."""
  tasks(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskFilter

    """The method to use when ordering \`Task\`."""
    orderBy: [TaskOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskConnection

  """Reads and enables pagination through a set of \`TaskLabel\`."""
  taskLabels(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: TaskLabelCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: TaskLabelFilter

    """The method to use when ordering \`TaskLabel\`."""
    orderBy: [TaskLabelOrderBy!] = [PRIMARY_KEY_ASC]
  ): TaskLabelConnection

  """Reads and enables pagination through a set of \`User\`."""
  users(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: UserCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: UserFilter

    """The method to use when ordering \`User\`."""
    orderBy: [UserOrderBy!] = [PRIMARY_KEY_ASC]
  ): UserConnection

  """Reads and enables pagination through a set of \`UserPreference\`."""
  userPreferences(
    """Only read the first \`n\` values of the set."""
    first: Int

    """Only read the last \`n\` values of the set."""
    last: Int

    """
    Skip the first \`n\` values from our \`after\` cursor, an alternative to cursor
    based pagination. May not be used with \`last\`.
    """
    offset: Int

    """Read all values in the set before (above) this cursor."""
    before: Cursor

    """Read all values in the set after (below) this cursor."""
    after: Cursor

    """
    A condition to be used in determining which values should be returned by the collection.
    """
    condition: UserPreferenceCondition

    """
    A filter to be used in determining which values should be returned by the collection.
    """
    filter: UserPreferenceFilter

    """The method to use when ordering \`UserPreference\`."""
    orderBy: [UserPreferenceOrderBy!] = [PRIMARY_KEY_ASC]
  ): UserPreferenceConnection

  """
  Returns the currently authenticated user (observer).
  Returns null if not authenticated.
  """
  observer: Observer

  """The user this request acts as (an API token acts as its creator)."""
  viewer: Viewer

  """
  The workspaces this request can act in: the single workspace of an API
  token, or every workspace of a signed-in user.
  """
  viewerWorkspaces: [ViewerWorkspace!]!

  """
  List a workspace's webhook endpoints (requires workspace admin). Secret-less.
  """
  webhookEndpoints(organizationId: String!): [WebhookEndpointInfo!]

  """List a workspace's API tokens (requires workspace admin). Secret-less."""
  apiTokens(organizationId: String!): [ApiTokenInfo!]

  """Products connected to a project (requires project member)."""
  projectProductGrants(projectId: UUID!): [ProjectProductGrant!]

  """
  A project's calendar feed status (requires workspace admin). Secret-less.
  """
  calendarFeed(projectId: UUID!): CalendarFeedStatus

  """Your own calendar feed status for a workspace. Secret-less."""
  myCalendarFeed(organizationId: String!): MyCalendarFeedStatus

  """
  Fetch (and cache) OpenGraph/favicon preview metadata for an http(s) URL.
  """
  linkPreview(url: String!): LinkPreview

  """
  Audit/activity trail for a task (most recent first). Requires Member
  permission on the task's project. Empty when Chronicle is not configured.
  """
  taskActivity(taskId: UUID!): [TaskActivityEntry!]
}

"""
The root mutation type which contains root level fields which mutate data.
"""
type Mutation {
  """Creates a single \`Assignee\`."""
  createAssignee(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateAssigneeInput!
  ): CreateAssigneePayload

  """Creates a single \`Column\`."""
  createColumn(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateColumnInput!
  ): CreateColumnPayload

  """Creates a single \`Emoji\`."""
  createEmoji(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateEmojiInput!
  ): CreateEmojiPayload

  """Creates a single \`Label\`."""
  createLabel(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateLabelInput!
  ): CreateLabelPayload

  """Creates a single \`NotificationPreference\`."""
  createNotificationPreference(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateNotificationPreferenceInput!
  ): CreateNotificationPreferencePayload

  """Creates a single \`Post\`."""
  createPost(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreatePostInput!
  ): CreatePostPayload

  """Creates a single \`Project\`."""
  createProject(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateProjectInput!
  ): CreateProjectPayload

  """Creates a single \`ProjectColumn\`."""
  createProjectColumn(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateProjectColumnInput!
  ): CreateProjectColumnPayload

  """Creates a single \`ProjectLink\`."""
  createProjectLink(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateProjectLinkInput!
  ): CreateProjectLinkPayload

  """Creates a single \`Task\`."""
  createTask(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateTaskInput!
  ): CreateTaskPayload

  """Creates a single \`TaskLabel\`."""
  createTaskLabel(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateTaskLabelInput!
  ): CreateTaskLabelPayload

  """Creates a single \`User\`."""
  createUser(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateUserInput!
  ): CreateUserPayload

  """Creates a single \`UserPreference\`."""
  createUserPreference(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateUserPreferenceInput!
  ): CreateUserPreferencePayload

  """Updates a single \`Column\` using a unique key and a patch."""
  updateColumn(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateColumnInput!
  ): UpdateColumnPayload

  """Updates a single \`Emoji\` using a unique key and a patch."""
  updateEmoji(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateEmojiInput!
  ): UpdateEmojiPayload

  """Updates a single \`Label\` using a unique key and a patch."""
  updateLabel(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateLabelInput!
  ): UpdateLabelPayload

  """
  Updates a single \`NotificationPreference\` using a unique key and a patch.
  """
  updateNotificationPreference(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateNotificationPreferenceInput!
  ): UpdateNotificationPreferencePayload

  """Updates a single \`Post\` using a unique key and a patch."""
  updatePost(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdatePostInput!
  ): UpdatePostPayload

  """Updates a single \`Project\` using a unique key and a patch."""
  updateProject(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateProjectInput!
  ): UpdateProjectPayload

  """Updates a single \`ProjectColumn\` using a unique key and a patch."""
  updateProjectColumn(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateProjectColumnInput!
  ): UpdateProjectColumnPayload

  """Updates a single \`ProjectLink\` using a unique key and a patch."""
  updateProjectLink(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateProjectLinkInput!
  ): UpdateProjectLinkPayload

  """Updates a single \`Setting\` using a unique key and a patch."""
  updateSetting(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateSettingInput!
  ): UpdateSettingPayload

  """Updates a single \`Task\` using a unique key and a patch."""
  updateTask(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateTaskInput!
  ): UpdateTaskPayload

  """Updates a single \`User\` using a unique key and a patch."""
  updateUser(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateUserInput!
  ): UpdateUserPayload

  """Updates a single \`UserPreference\` using a unique key and a patch."""
  updateUserPreference(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: UpdateUserPreferenceInput!
  ): UpdateUserPreferencePayload

  """Deletes a single \`Assignee\` using a unique key."""
  deleteAssignee(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteAssigneeInput!
  ): DeleteAssigneePayload

  """Deletes a single \`Column\` using a unique key."""
  deleteColumn(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteColumnInput!
  ): DeleteColumnPayload

  """Deletes a single \`Emoji\` using a unique key."""
  deleteEmoji(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteEmojiInput!
  ): DeleteEmojiPayload

  """Deletes a single \`Label\` using a unique key."""
  deleteLabel(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteLabelInput!
  ): DeleteLabelPayload

  """Deletes a single \`NotificationPreference\` using a unique key."""
  deleteNotificationPreference(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteNotificationPreferenceInput!
  ): DeleteNotificationPreferencePayload

  """Deletes a single \`Post\` using a unique key."""
  deletePost(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeletePostInput!
  ): DeletePostPayload

  """Deletes a single \`Project\` using a unique key."""
  deleteProject(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteProjectInput!
  ): DeleteProjectPayload

  """Deletes a single \`ProjectColumn\` using a unique key."""
  deleteProjectColumn(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteProjectColumnInput!
  ): DeleteProjectColumnPayload

  """Deletes a single \`ProjectLink\` using a unique key."""
  deleteProjectLink(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteProjectLinkInput!
  ): DeleteProjectLinkPayload

  """Deletes a single \`Task\` using a unique key."""
  deleteTask(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteTaskInput!
  ): DeleteTaskPayload

  """Deletes a single \`TaskLabel\` using a unique key."""
  deleteTaskLabel(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteTaskLabelInput!
  ): DeleteTaskLabelPayload

  """Deletes a single \`User\` using a unique key."""
  deleteUser(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteUserInput!
  ): DeleteUserPayload

  """Deletes a single \`UserPreference\` using a unique key."""
  deleteUserPreference(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteUserPreferenceInput!
  ): DeleteUserPreferencePayload

  """
  Move a task to a column in another project within the same workspace.
  Requires member permission on both the source and destination project,
  plus authorship of the task or editor permission on both.
  """
  moveTask(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: MoveTaskInput!
  ): MoveTaskPayload

  """
  Register a webhook endpoint for a workspace (requires workspace admin).
  """
  createWebhookEndpoint(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateWebhookEndpointInput!
  ): CreateWebhookEndpointPayload

  """Rotate an endpoint's signing secret (requires workspace admin)."""
  rotateWebhookEndpointSecret(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: RotateWebhookEndpointSecretInput!
  ): RotateWebhookEndpointSecretPayload

  """Enable or disable an endpoint (requires workspace admin)."""
  setWebhookEndpointEnabled(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: SetWebhookEndpointEnabledInput!
  ): WebhookEndpointInfo

  """Delete an endpoint (requires workspace admin)."""
  deleteWebhookEndpoint(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: DeleteWebhookEndpointInput!
  ): DeleteWebhookEndpointPayload

  """Issue a scoped API token for a workspace (requires workspace admin)."""
  createApiToken(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateApiTokenInput!
  ): CreateApiTokenPayload

  """Revoke an API token (requires workspace admin)."""
  revokeApiToken(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: RevokeApiTokenInput!
  ): RevokeApiTokenPayload

  """Disconnect a product from a project (requires project admin)."""
  revokeProductProjectGrant(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: RevokeProductProjectGrantInput!
  ): RevokeProductProjectGrantPayload

  """
  Create or regenerate a project's calendar feed URL (requires workspace admin). Returns the URL once.
  """
  createCalendarFeedToken(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: CreateCalendarFeedTokenInput!
  ): CreateCalendarFeedTokenPayload

  """Revoke a project's calendar feed URL (requires workspace admin)."""
  revokeCalendarFeedToken(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: RevokeCalendarFeedTokenInput!
  ): RevokeCalendarFeedTokenPayload

  """
  Create or regenerate your own cross-project calendar feed URL. Returns the URL once.
  """
  createMyCalendarFeedToken(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: MyCalendarFeedInput!
  ): CreateMyCalendarFeedTokenPayload

  """Revoke your own calendar feed URL for a workspace."""
  revokeMyCalendarFeedToken(
    """
    The exclusive input argument for this mutation. An object type, make sure to see documentation for this object’s fields.
    """
    input: MyCalendarFeedInput!
  ): RevokeMyCalendarFeedTokenPayload
}

"""A single audit/activity entry for a task, sourced from Chronicle."""
type TaskActivityEntry {
  """Chronicle event id."""
  id: String

  """Machine action, e.g. task.updated."""
  action: String

  """Display name of who performed the action, if known."""
  actorName: String

  """Human-readable summary, e.g. "Alice updated task 'MRKT-3'"."""
  summary: String

  """Field-level detail for updates, e.g. "moved this task to Done"."""
  detail: String

  """ISO timestamp the event occurred."""
  occurredAt: String

  """Relative time for display, e.g. "2 hours ago"."""
  relativeTime: String
}`;
export const objects = {
  Query: {
    assertStep() {
      return !0;
    },
    plans: {
      apiTokens(_$root, fieldArgs) {
        const $organizationId = fieldArgs.getRaw("organizationId"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $organizationId], async ([observer, accessToken, authzCache, organizationId]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          return listApiTokens(organizationId);
        }, !1);
      },
      assignee: Query_assigneePlan,
      assigneeById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Assignee($nodeId);
      },
      assigneeByTaskIdAndUserId: Query_assigneePlan,
      assignees: {
        plan() {
          return connection(spec_resource_assigneePgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      attachment(_$root, {
        $rowId
      }) {
        return spec_resource_attachmentPgResource.get({
          id: $rowId
        });
      },
      attachmentById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Attachment($nodeId);
      },
      attachments: {
        plan() {
          return connection(spec_resource_attachmentPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      calendarFeed(_$root, fieldArgs) {
        const $projectId = fieldArgs.getRaw("projectId"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $projectId], async ([observer, accessToken, authzCache, projectId]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await projectOrganizationId(projectId);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const token = await getCalendarFeedToken(projectId, organizationId);
          return {
            projectId,
            enabled: token !== null,
            createdAt: token?.createdAt ?? null,
            lastUsedAt: token?.lastUsedAt ?? null
          };
        }, !1);
      },
      column(_$root, {
        $rowId
      }) {
        return spec_resource_columnPgResource.get({
          id: $rowId
        });
      },
      columnById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Column($nodeId);
      },
      columns: {
        plan() {
          return connection(spec_resource_columnPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      emoji(_$root, {
        $rowId
      }) {
        return spec_resource_emojiPgResource.get({
          id: $rowId
        });
      },
      emojiById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Emoji($nodeId);
      },
      emojis: {
        plan() {
          return connection(spec_resource_emojiPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      id($parent) {
        const specifier = nodeIdHandlerByTypeName.Query.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandlerByTypeName.Query.codec.name].encode);
      },
      label(_$root, {
        $rowId
      }) {
        return spec_resource_labelPgResource.get({
          id: $rowId
        });
      },
      labelById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Label($nodeId);
      },
      labels: {
        plan() {
          return connection(spec_resource_labelPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      linkPreview(_$root, fieldArgs) {
        const $url = fieldArgs.getRaw("url"),
          $observer = context().get("observer");
        return lambda([$observer, $url], async ([observer, url]) => {
          if (!observer) throw Error("Unauthorized");
          return getOrCreateUnfurl(pgPool, url);
        }, !1);
      },
      linkUnfurlById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_LinkUnfurl($nodeId);
      },
      myCalendarFeed(_$root, fieldArgs) {
        const $organizationId = fieldArgs.getRaw("organizationId"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $organizationId], async values => {
          const [observer, accessToken, authzCache, organizationId] = values;
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "member", accessToken, authzCache))) throw Error("Unauthorized");
          const token = await getUserCalendarFeedToken(observer.id, organizationId);
          return {
            enabled: token !== null,
            createdAt: token?.createdAt ?? null,
            lastUsedAt: token?.lastUsedAt ?? null
          };
        }, !1);
      },
      node(_$root, fieldArgs) {
        return fieldArgs.getRaw("id");
      },
      notificationPreference(_$root, {
        $rowId
      }) {
        return spec_resource_notification_preferencePgResource.get({
          id: $rowId
        });
      },
      notificationPreferenceById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_NotificationPreference($nodeId);
      },
      notificationPreferenceByUserId(_$root, {
        $userId
      }) {
        return spec_resource_notification_preferencePgResource.get({
          user_id: $userId
        });
      },
      notificationPreferences: {
        plan() {
          return connection(spec_resource_notification_preferencePgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      observer() {
        const $observer = context().get("observer");
        return lambda($observer, observer => {
          if (!observer) return null;
          const result = {};
          for (const field of allFields) {
            const key = field.contextKey ?? field.name;
            if (key === "rowId") result[key] = observer.id;else result[key] = observer[key];
          }
          return result;
        });
      },
      post(_$root, {
        $rowId
      }) {
        return spec_resource_postPgResource.get({
          id: $rowId
        });
      },
      postById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Post($nodeId);
      },
      posts: {
        plan() {
          return connection(spec_resource_postPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      project(_$root, {
        $rowId
      }) {
        return spec_resource_projectPgResource.get({
          id: $rowId
        });
      },
      projectById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Project($nodeId);
      },
      projectBySlugAndOrganizationId(_$root, {
        $slug,
        $organizationId
      }) {
        return spec_resource_projectPgResource.get({
          slug: $slug,
          organization_id: $organizationId
        });
      },
      projectColumn(_$root, {
        $rowId
      }) {
        return spec_resource_project_columnPgResource.get({
          id: $rowId
        });
      },
      projectColumnById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_ProjectColumn($nodeId);
      },
      projectColumns: {
        plan() {
          return connection(spec_resource_project_columnPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      projectLabel(_$root, {
        $rowId
      }) {
        return spec_resource_project_labelPgResource.get({
          id: $rowId
        });
      },
      projectLabelById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_ProjectLabel($nodeId);
      },
      projectLabels: {
        plan() {
          return connection(spec_resource_project_labelPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      projectLink(_$root, {
        $rowId
      }) {
        return spec_resource_project_linkPgResource.get({
          id: $rowId
        });
      },
      projectLinkById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_ProjectLink($nodeId);
      },
      projectLinks: {
        plan() {
          return connection(spec_resource_project_linkPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      projectProductGrants(_$root, fieldArgs) {
        const $projectId = fieldArgs.getRaw("projectId"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $projectId], async ([observer, accessToken, authzCache, projectId]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "project", projectId, "member", accessToken, authzCache))) throw Error("Unauthorized");
          return listProjectProductGrants(projectId);
        }, !1);
      },
      projectProjectLabel(_$root, {
        $projectId,
        $projectLabelId
      }) {
        return spec_resource_project_project_labelPgResource.get({
          project_id: $projectId,
          project_label_id: $projectLabelId
        });
      },
      projectProjectLabelById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_ProjectProjectLabel($nodeId);
      },
      projectProjectLabels: {
        plan() {
          return connection(spec_resource_project_project_labelPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      projects: {
        plan() {
          return connection(spec_resource_projectPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      query() {
        return constant(EMPTY_OBJECT3);
      },
      setting(_$root, {
        $rowId
      }) {
        return spec_resource_settingsPgResource.get({
          id: $rowId
        });
      },
      settingById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Setting($nodeId);
      },
      settingByOrganizationId(_$root, {
        $organizationId
      }) {
        return spec_resource_settingsPgResource.get({
          organization_id: $organizationId
        });
      },
      settings: {
        plan() {
          return connection(spec_resource_settingsPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      task(_$root, {
        $rowId
      }) {
        return spec_resource_taskPgResource.get({
          id: $rowId
        });
      },
      taskActivity(_$root, fieldArgs) {
        const $taskId = fieldArgs.getRaw("taskId"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $taskId], async ([observer, accessToken, authzCache, taskId]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const row = (await pgPool.query(`SELECT p.id AS project_id, p.organization_id,
                          t.created_at, u.name AS author_name
                   FROM task t
                   JOIN project p ON p.id = t.project_id
                   LEFT JOIN "user" u ON u.id = t.author_id
                   WHERE t.id = $1`, [taskId])).rows[0];
          if (!row) throw Error("Task not found");
          if (!(await checkPermission(observer.identityProviderId, "project", row.project_id, "member", accessToken, authzCache))) throw Error("Unauthorized");
          return fetchTaskActivity({
            organizationId: row.organization_id,
            taskId,
            createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
            authorName: row.author_name
          });
        }, !1);
      },
      taskById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_Task($nodeId);
      },
      taskByProjectIdAndNumber(_$root, {
        $projectId,
        $number
      }) {
        return spec_resource_taskPgResource.get({
          project_id: $projectId,
          number: $number
        });
      },
      taskLabel: Query_taskLabelPlan,
      taskLabelById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_TaskLabel($nodeId);
      },
      taskLabelByTaskIdAndLabelId: Query_taskLabelPlan,
      taskLabels: {
        plan() {
          return connection(spec_resource_task_labelPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      tasks: {
        plan() {
          return connection(spec_resource_taskPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      user(_$root, {
        $rowId
      }) {
        return spec_resource_userPgResource.get({
          id: $rowId
        });
      },
      userByEmail(...planParams) {
        const smartPlan = (...overrideParams) => {
            const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
              $prev = oldPlan.apply(this, args);
            if (!($prev instanceof ExecutableStep)) {
              console.error(`Wrapped a plan function at Query.userByEmail, but that function did not return a step!
${String(oldPlan)}`);
              throw Error("Wrapped a plan function, but that function did not return a step!");
            }
            args[1].autoApply($prev);
            return $prev;
          },
          [$source, fieldArgs, info] = planParams,
          $newPlan = planWrapper(smartPlan, $source, fieldArgs, info);
        if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
        if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
        return $newPlan;
      },
      userById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_User($nodeId);
      },
      userByIdentityProviderId(_$root, {
        $identityProviderId
      }) {
        return spec_resource_userPgResource.get({
          identity_provider_id: $identityProviderId
        });
      },
      userPreference(_$root, {
        $rowId
      }) {
        return spec_resource_user_preferencePgResource.get({
          id: $rowId
        });
      },
      userPreferenceById(_$parent, args) {
        const $nodeId = args.getRaw("id");
        return nodeFetcher_UserPreference($nodeId);
      },
      userPreferenceByUserIdAndProjectId(_$root, {
        $userId,
        $projectId
      }) {
        return spec_resource_user_preferencePgResource.get({
          user_id: $userId,
          project_id: $projectId
        });
      },
      userPreferences: {
        plan() {
          return connection(spec_resource_user_preferencePgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      users: {
        plan() {
          return connection(spec_resource_userPgResource.find());
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      viewer() {
        return lambda(context().get("observer"), observer => observer ? {
          id: observer.id,
          name: observer.name
        } : null);
      },
      viewerWorkspaces() {
        return lambda(context(), ctx => {
          const c = ctx;
          if (c.apiTokenPrincipal) return [{
            id: c.apiTokenPrincipal.organizationId,
            slug: null,
            name: null
          }];
          if (!c.observer) return [];
          return (c.organizations ?? []).map(org => ({
            id: org.id,
            slug: org.slug ?? null,
            name: org.name ?? null
          }));
        });
      },
      webhookEndpoints(_$root, fieldArgs) {
        const $organizationId = fieldArgs.getRaw("organizationId"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $organizationId], async ([observer, accessToken, authzCache, organizationId]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          return listWebhookEndpoints(organizationId);
        }, !1);
      }
    }
  },
  Mutation: {
    assertStep: __ValueStep,
    plans: {
      createApiToken(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", input.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const {
            token,
            secret
          } = await createApiToken({
            organizationId: input.organizationId,
            name: input.name,
            scopes: input.scopes,
            createdBy: observer.identityProviderId
          });
          return {
            id: token.id,
            name: token.name,
            token: secret
          };
        }, !1);
      },
      createAssignee: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan2.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createAssignee, but that function did not return a step!
${String(oldPlan2)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper5(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createCalendarFeedToken(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await projectOrganizationId(input.projectId);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const {
            secret
          } = await createCalendarFeedToken({
            organizationId,
            projectId: input.projectId,
            createdBy: observer.identityProviderId
          });
          return {
            projectId: input.projectId,
            url: calendarFeedUrl(secret)
          };
        }, !1);
      },
      createColumn: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan6.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createColumn, but that function did not return a step!
${String(oldPlan6)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper8(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createEmoji: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan9.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createEmoji, but that function did not return a step!
${String(oldPlan9)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper9(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createLabel: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan10.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createLabel, but that function did not return a step!
${String(oldPlan10)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper11(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createMyCalendarFeedToken(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", input.organizationId, "member", accessToken, authzCache))) throw Error("Unauthorized");
          const {
            secret
          } = await createUserCalendarFeedToken({
            organizationId: input.organizationId,
            userId: observer.id,
            createdBy: observer.identityProviderId
          });
          return {
            url: calendarFeedUrl(secret)
          };
        }, !1);
      },
      createNotificationPreference: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan12.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createNotificationPreference, but that function did not return a step!
${String(oldPlan12)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper12(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createPost: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan13.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createPost, but that function did not return a step!
${String(oldPlan13)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper17(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createProject: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan18.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createProject, but that function did not return a step!
${String(oldPlan18)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper24(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createProjectColumn: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan25.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createProjectColumn, but that function did not return a step!
${String(oldPlan25)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper25(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createProjectLink: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan26.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createProjectLink, but that function did not return a step!
${String(oldPlan26)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper26(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createTask: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan27.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createTask, but that function did not return a step!
${String(oldPlan27)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper31(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createTaskLabel: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan32.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createTaskLabel, but that function did not return a step!
${String(oldPlan32)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper33(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createUser: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan34.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createUser, but that function did not return a step!
${String(oldPlan34)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper34(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createUserPreference: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan35.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.createUserPreference, but that function did not return a step!
${String(oldPlan35)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper35(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToInsert
        }
      },
      createWebhookEndpoint(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", input.organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const {
            endpoint,
            secret
          } = await createWebhookEndpoint({
            organizationId: input.organizationId,
            url: input.url,
            eventTypes: input.eventTypes ?? null,
            createdBy: observer.identityProviderId
          });
          return {
            id: endpoint.id,
            url: endpoint.url,
            enabled: endpoint.enabled,
            secret
          };
        }, !1);
      },
      deleteAssignee: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan63.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteAssignee, but that function did not return a step!
${String(oldPlan63)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper65(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteColumn: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan66.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteColumn, but that function did not return a step!
${String(oldPlan66)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper67(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteEmoji: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan68.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteEmoji, but that function did not return a step!
${String(oldPlan68)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper68(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteLabel: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan69.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteLabel, but that function did not return a step!
${String(oldPlan69)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper70(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteNotificationPreference: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan71.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteNotificationPreference, but that function did not return a step!
${String(oldPlan71)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper71(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deletePost: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan72.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deletePost, but that function did not return a step!
${String(oldPlan72)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper74(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteProject: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan75.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteProject, but that function did not return a step!
${String(oldPlan75)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper79(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteProjectColumn: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan80.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteProjectColumn, but that function did not return a step!
${String(oldPlan80)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper80(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteProjectLink: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan81.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteProjectLink, but that function did not return a step!
${String(oldPlan81)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper81(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteTask: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan82.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteTask, but that function did not return a step!
${String(oldPlan82)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper84(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteTaskLabel: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan85.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteTaskLabel, but that function did not return a step!
${String(oldPlan85)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper86(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteUser: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan87.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteUser, but that function did not return a step!
${String(oldPlan87)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper87(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteUserPreference: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan88.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.deleteUserPreference, but that function did not return a step!
${String(oldPlan88)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper88(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      deleteWebhookEndpoint(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await webhookEndpointOrganizationId(input.id);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const deleted = await deleteWebhookEndpoint(input.id, organizationId);
          return {
            id: input.id,
            deleted
          };
        }, !1);
      },
      moveTask(...planParams) {
        const smartPlan = (...overrideParams) => {
            const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
              $prev = Mutation_moveTask_plan.apply(this, args);
            if (!($prev instanceof ExecutableStep)) {
              console.error(`Wrapped a plan function at Mutation.moveTask, but that function did not return a step!
${String(Mutation_moveTask_plan)}`);
              throw Error("Wrapped a plan function, but that function did not return a step!");
            }
            args[1].autoApply($prev);
            return $prev;
          },
          [$source, fieldArgs, info] = planParams,
          $newPlan = planWrapper89(smartPlan, $source, fieldArgs, info);
        if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
        if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
        return $newPlan;
      },
      revokeApiToken(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await apiTokenOrganizationId(input.id);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const revoked = await revokeApiToken(input.id, organizationId);
          return {
            id: input.id,
            revoked
          };
        }, !1);
      },
      revokeCalendarFeedToken(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await projectOrganizationId(input.projectId);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const revoked = await revokeCalendarFeedToken(input.projectId, organizationId);
          return {
            projectId: input.projectId,
            revoked
          };
        }, !1);
      },
      revokeMyCalendarFeedToken(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          if (!(await checkPermission(observer.identityProviderId, "organization", input.organizationId, "member", accessToken, authzCache))) throw Error("Unauthorized");
          return {
            revoked: await revokeUserCalendarFeedToken(observer.id, input.organizationId)
          };
        }, !1);
      },
      revokeProductProjectGrant(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const projectId = await productGrantProjectId(input.id);
          if (!projectId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "project", projectId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const revoked = await revokeProjectProductGrant(input.id);
          return {
            id: input.id,
            revoked
          };
        }, !1);
      },
      rotateWebhookEndpointSecret(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await webhookEndpointOrganizationId(input.id);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          const secret = await rotateWebhookEndpointSecret(input.id, organizationId);
          return {
            id: input.id,
            secret
          };
        }, !1);
      },
      setWebhookEndpointEnabled(_$root, fieldArgs) {
        const $input = fieldArgs.getRaw("input"),
          $observer = context().get("observer"),
          $accessToken = context().get("accessToken"),
          $authzCache = context().get("authzCache");
        return lambda([$observer, $accessToken, $authzCache, $input], async ([observer, accessToken, authzCache, input]) => {
          if (!observer || !accessToken) throw Error("Unauthorized");
          const organizationId = await webhookEndpointOrganizationId(input.id);
          if (!organizationId) throw Error("Not found");
          if (!(await checkPermission(observer.identityProviderId, "organization", organizationId, "admin", accessToken, authzCache))) throw Error("Unauthorized");
          return setWebhookEndpointEnabled(input.id, organizationId, input.enabled);
        }, !1);
      },
      updateColumn: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan36.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateColumn, but that function did not return a step!
${String(oldPlan36)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper38(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateEmoji: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan39.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateEmoji, but that function did not return a step!
${String(oldPlan39)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper39(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateLabel: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan40.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateLabel, but that function did not return a step!
${String(oldPlan40)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper41(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateNotificationPreference: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan42.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateNotificationPreference, but that function did not return a step!
${String(oldPlan42)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper42(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updatePost: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan43.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updatePost, but that function did not return a step!
${String(oldPlan43)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper17(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateProject: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan48.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateProject, but that function did not return a step!
${String(oldPlan48)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper24(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateProjectColumn: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan53.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateProjectColumn, but that function did not return a step!
${String(oldPlan53)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper53(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateProjectLink: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan54.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateProjectLink, but that function did not return a step!
${String(oldPlan54)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper54(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateSetting: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan55.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateSetting, but that function did not return a step!
${String(oldPlan55)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper55(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateTask: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan56.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateTask, but that function did not return a step!
${String(oldPlan56)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper31(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateUser: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan61.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateUser, but that function did not return a step!
${String(oldPlan61)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper61(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      },
      updateUserPreference: {
        plan(...planParams) {
          const smartPlan = (...overrideParams) => {
              const args = [...overrideParams.concat(planParams.slice(overrideParams.length))],
                $prev = oldPlan62.apply(this, args);
              if (!($prev instanceof ExecutableStep)) {
                console.error(`Wrapped a plan function at Mutation.updateUserPreference, but that function did not return a step!
${String(oldPlan62)}`);
                throw Error("Wrapped a plan function, but that function did not return a step!");
              }
              args[1].autoApply($prev);
              return $prev;
            },
            [$source, fieldArgs, info] = planParams,
            $newPlan = planWrapper62(smartPlan, $source, fieldArgs, info);
          if ($newPlan === void 0) throw Error("Your plan wrapper didn't return anything; it must return a step or null!");
          if ($newPlan !== null && !isStep($newPlan)) throw Error(`Your plan wrapper returned something other than a step... It must return a step (or null). (Returned: ${inspect($newPlan)})`);
          return $newPlan;
        },
        args: {
          input: applyInputToUpdateOrDelete
        }
      }
    }
  },
  ApiTokenInfo: {
    plans: {
      createdAt: WebhookEndpointInfo_createdAt_plan,
      id: MoveTaskPayload_taskId_plan,
      lastUsedAt: ApiTokenInfo_lastUsedAt_plan,
      name: CreateApiTokenPayload_name_plan,
      revoked: RevokeApiTokenPayload_revoked_plan,
      scopes($row) {
        return lambda($row, r => r?.["scopes"] ?? null);
      }
    }
  },
  Assignee: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      deletedAt: Assignee_deletedAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_Assignee.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Assignee.codec.name].encode);
      },
      task: Assignee_taskPlan,
      taskId: Assignee_taskIdPlan,
      updatedAt: Assignee_updatedAtPlan,
      user: Assignee_userPlan,
      userId: Assignee_userIdPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of assigneeUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_assigneePgResource.get(spec);
    }
  },
  AssigneeAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  AssigneeConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  AssigneeDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      deletedAt($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.timestamptz, "deleted_at", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      taskId: AssigneeDistinctCountAggregates_taskIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      userId: AssigneeDistinctCountAggregates_userIdPlan
    }
  },
  Attachment: {
    assertStep: assertPgClassSingleStep,
    plans: {
      author: Task_authorPlan,
      authorId: Task_authorIdPlan,
      createdAt: Assignee_createdAtPlan,
      fileSize($record) {
        return $record.get("file_size");
      },
      id($parent) {
        const specifier = nodeIdHandler_Attachment.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Attachment.codec.name].encode);
      },
      mimeType($record) {
        return $record.get("mime_type");
      },
      organizationId: Attachment_organizationIdPlan,
      post: Emoji_postPlan,
      postId: Emoji_postIdPlan,
      rowId: Task_rowIdPlan,
      storageKey($record) {
        return $record.get("storage_key");
      },
      task: Assignee_taskPlan,
      taskId: Assignee_taskIdPlan,
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of attachmentUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_attachmentPgResource.get(spec);
    }
  },
  AttachmentAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      average: pgAggregatesPlanAggregates,
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan,
      max: pgAggregatesPlanAggregates,
      min: pgAggregatesPlanAggregates,
      stddevPopulation: pgAggregatesPlanAggregates,
      stddevSample: pgAggregatesPlanAggregates,
      sum: pgAggregatesPlanAggregates,
      variancePopulation: pgAggregatesPlanAggregates,
      varianceSample: pgAggregatesPlanAggregates
    }
  },
  AttachmentAverageAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      }
    }
  },
  AttachmentConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  AttachmentDistinctCountAggregates: {
    plans: {
      authorId: AttachmentDistinctCountAggregates_authorIdPlan,
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      filename($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "filename", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      kind($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "kind", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      metadata($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.jsonb, "metadata", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      mimeType($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "mime_type", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      organizationId: AttachmentDistinctCountAggregates_organizationIdPlan,
      postId: EmojiDistinctCountAggregates_postIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      storageKey($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "storage_key", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      taskId: AssigneeDistinctCountAggregates_taskIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      url: AttachmentDistinctCountAggregates_urlPlan,
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      }
    }
  },
  AttachmentMaxAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      }
    }
  },
  AttachmentMinAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      }
    }
  },
  AttachmentStddevPopulationAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      }
    }
  },
  AttachmentStddevSampleAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      }
    }
  },
  AttachmentSumAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      }
    }
  },
  AttachmentVariancePopulationAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      }
    }
  },
  AttachmentVarianceSampleAggregates: {
    plans: {
      fileSize($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "file_size", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      },
      height($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "height", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      },
      width($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "width", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      }
    }
  },
  CalendarFeedStatus: {
    plans: {
      createdAt: WebhookEndpointInfo_createdAt_plan,
      enabled: WebhookEndpointInfo_enabled_plan,
      lastUsedAt: ApiTokenInfo_lastUsedAt_plan,
      projectId: MoveTaskPayload_projectId_plan
    }
  },
  Column: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_Column.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Column.codec.name].encode);
      },
      isDone($record) {
        return $record.get("is_done");
      },
      project: Task_projectPlan,
      projectId: Task_projectIdPlan,
      rowId: Task_rowIdPlan,
      tasks: {
        plan($record) {
          const $records = spec_resource_taskPgResource.find({
            column_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of columnUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_columnPgResource.get(spec);
    }
  },
  ColumnAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  ColumnConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  ColumnDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      icon: ColumnDistinctCountAggregates_iconPlan,
      index: ColumnDistinctCountAggregates_indexPlan,
      isDone($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "is_done", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      projectId: TaskDistinctCountAggregates_projectIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      title: PostDistinctCountAggregates_titlePlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  CreateApiTokenPayload: {
    plans: {
      id: MoveTaskPayload_taskId_plan,
      name: CreateApiTokenPayload_name_plan,
      token($row) {
        return lambda($row, r => r?.["token"] ?? null);
      }
    }
  },
  CreateAssigneePayload: {
    assertStep: assertStep,
    plans: {
      assignee: planCreatePayloadResult,
      assigneeEdge: CreateAssigneePayload_assigneeEdgePlan,
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan
    }
  },
  CreateCalendarFeedTokenPayload: {
    plans: {
      projectId: MoveTaskPayload_projectId_plan,
      url: WebhookEndpointInfo_url_plan
    }
  },
  CreateColumnPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      column: planCreatePayloadResult,
      columnEdge: CreateColumnPayload_columnEdgePlan,
      query: queryPlan
    }
  },
  CreateEmojiPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      emoji: planCreatePayloadResult,
      emojiEdge: CreateEmojiPayload_emojiEdgePlan,
      query: queryPlan
    }
  },
  CreateLabelPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      label: planCreatePayloadResult,
      labelEdge: CreateLabelPayload_labelEdgePlan,
      query: queryPlan
    }
  },
  CreateMyCalendarFeedTokenPayload: {
    plans: {
      url: WebhookEndpointInfo_url_plan
    }
  },
  CreateNotificationPreferencePayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      notificationPreference: planCreatePayloadResult,
      notificationPreferenceEdge: CreateNotificationPreferencePayload_notificationPreferenceEdgePlan,
      query: queryPlan
    }
  },
  CreatePostPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      post: planCreatePayloadResult,
      postEdge: CreatePostPayload_postEdgePlan,
      query: queryPlan
    }
  },
  CreateProjectColumnPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      projectColumn: planCreatePayloadResult,
      projectColumnEdge: CreateProjectColumnPayload_projectColumnEdgePlan,
      query: queryPlan
    }
  },
  CreateProjectLinkPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      projectLink: planCreatePayloadResult,
      projectLinkEdge: CreateProjectLinkPayload_projectLinkEdgePlan,
      query: queryPlan
    }
  },
  CreateProjectPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      project: planCreatePayloadResult,
      projectEdge: CreateProjectPayload_projectEdgePlan,
      query: queryPlan
    }
  },
  CreateTaskLabelPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      taskLabel: planCreatePayloadResult,
      taskLabelEdge: CreateTaskLabelPayload_taskLabelEdgePlan
    }
  },
  CreateTaskPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      task: planCreatePayloadResult,
      taskEdge: CreateTaskPayload_taskEdgePlan
    }
  },
  CreateUserPayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      user: planCreatePayloadResult,
      userEdge: CreateUserPayload_userEdgePlan
    }
  },
  CreateUserPreferencePayload: {
    assertStep: assertStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      userPreference: planCreatePayloadResult,
      userPreferenceEdge: CreateUserPreferencePayload_userPreferenceEdgePlan
    }
  },
  CreateWebhookEndpointPayload: {
    plans: {
      enabled: WebhookEndpointInfo_enabled_plan,
      id: MoveTaskPayload_taskId_plan,
      secret: CreateWebhookEndpointPayload_secret_plan,
      url: WebhookEndpointInfo_url_plan
    }
  },
  DeleteAssigneePayload: {
    assertStep: ObjectStep,
    plans: {
      assignee: planCreatePayloadResult,
      assigneeEdge: CreateAssigneePayload_assigneeEdgePlan,
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedAssigneeId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Assignee.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      query: queryPlan
    }
  },
  DeleteColumnPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      column: planCreatePayloadResult,
      columnEdge: CreateColumnPayload_columnEdgePlan,
      deletedColumnId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Column.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      query: queryPlan
    }
  },
  DeleteEmojiPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedEmojiId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Emoji.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      emoji: planCreatePayloadResult,
      emojiEdge: CreateEmojiPayload_emojiEdgePlan,
      query: queryPlan
    }
  },
  DeleteLabelPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedLabelId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Label.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      label: planCreatePayloadResult,
      labelEdge: CreateLabelPayload_labelEdgePlan,
      query: queryPlan
    }
  },
  DeleteNotificationPreferencePayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedNotificationPreferenceId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_NotificationPreference.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      notificationPreference: planCreatePayloadResult,
      notificationPreferenceEdge: CreateNotificationPreferencePayload_notificationPreferenceEdgePlan,
      query: queryPlan
    }
  },
  DeletePostPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedPostId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Post.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      post: planCreatePayloadResult,
      postEdge: CreatePostPayload_postEdgePlan,
      query: queryPlan
    }
  },
  DeleteProjectColumnPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedProjectColumnId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_ProjectColumn.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      projectColumn: planCreatePayloadResult,
      projectColumnEdge: CreateProjectColumnPayload_projectColumnEdgePlan,
      query: queryPlan
    }
  },
  DeleteProjectLinkPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedProjectLinkId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_ProjectLink.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      projectLink: planCreatePayloadResult,
      projectLinkEdge: CreateProjectLinkPayload_projectLinkEdgePlan,
      query: queryPlan
    }
  },
  DeleteProjectPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedProjectId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Project.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      project: planCreatePayloadResult,
      projectEdge: CreateProjectPayload_projectEdgePlan,
      query: queryPlan
    }
  },
  DeleteTaskLabelPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedTaskLabelId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_TaskLabel.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      query: queryPlan,
      taskLabel: planCreatePayloadResult,
      taskLabelEdge: CreateTaskLabelPayload_taskLabelEdgePlan
    }
  },
  DeleteTaskPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedTaskId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_Task.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      query: queryPlan,
      task: planCreatePayloadResult,
      taskEdge: CreateTaskPayload_taskEdgePlan
    }
  },
  DeleteUserPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedUserId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_User.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      query: queryPlan,
      user: planCreatePayloadResult,
      userEdge: CreateUserPayload_userEdgePlan
    }
  },
  DeleteUserPreferencePayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      deletedUserPreferenceId($object) {
        const $record = $object.getStepForKey("result"),
          specifier = nodeIdHandler_UserPreference.plan($record);
        return lambda(specifier, base64JSONNodeIdCodec.encode);
      },
      query: queryPlan,
      userPreference: planCreatePayloadResult,
      userPreferenceEdge: CreateUserPreferencePayload_userPreferenceEdgePlan
    }
  },
  DeleteWebhookEndpointPayload: {
    plans: {
      deleted($row) {
        return lambda($row, r => r?.["deleted"] ?? null);
      },
      id: MoveTaskPayload_taskId_plan
    }
  },
  Emoji: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_Emoji.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Emoji.codec.name].encode);
      },
      post: Emoji_postPlan,
      postId: Emoji_postIdPlan,
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan,
      user: Assignee_userPlan,
      userId: Assignee_userIdPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of emojiUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_emojiPgResource.get(spec);
    }
  },
  EmojiAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  EmojiConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  EmojiDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      emoji($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "emoji", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      postId: EmojiDistinctCountAggregates_postIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      userId: AssigneeDistinctCountAggregates_userIdPlan
    }
  },
  Label: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_Label.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Label.codec.name].encode);
      },
      organizationId: Attachment_organizationIdPlan,
      project: Task_projectPlan,
      projectId: Task_projectIdPlan,
      rowId: Task_rowIdPlan,
      taskLabels: {
        plan($record) {
          const $records = spec_resource_task_labelPgResource.find({
            label_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of labelUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_labelPgResource.get(spec);
    }
  },
  LabelAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  LabelConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  LabelDistinctCountAggregates: {
    plans: {
      color: LabelDistinctCountAggregates_colorPlan,
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      icon: ColumnDistinctCountAggregates_iconPlan,
      name: ProjectDistinctCountAggregates_namePlan,
      organizationId: AttachmentDistinctCountAggregates_organizationIdPlan,
      projectId: TaskDistinctCountAggregates_projectIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  LinkPreview: {
    plans: {
      description($result) {
        return lambda($result, r => r?.["description"] ?? null);
      },
      faviconDataUri($result) {
        return lambda($result, r => r?.["faviconDataUri"] ?? null);
      },
      imageUrl($result) {
        return lambda($result, r => r?.["imageUrl"] ?? null);
      },
      status($result) {
        return lambda($result, r => r?.["status"] ?? null);
      },
      title($result) {
        return lambda($result, r => r?.["title"] ?? null);
      },
      url($result) {
        return lambda($result, r => r?.["url"] ?? null);
      }
    }
  },
  LinkUnfurl: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      faviconDataUri($record) {
        return $record.get("favicon_data_uri");
      },
      fetchedAt($record) {
        return $record.get("fetched_at");
      },
      id($parent) {
        const specifier = nodeIdHandler_LinkUnfurl.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_LinkUnfurl.codec.name].encode);
      },
      imageUrl($record) {
        return $record.get("image_url");
      },
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan,
      urlHash($record) {
        return $record.get("url_hash");
      }
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of link_unfurlUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_link_unfurlPgResource.get(spec);
    }
  },
  MoveTaskPayload: {
    plans: {
      columnId($row) {
        return lambda($row, r => r?.["columnId"] ?? null);
      },
      columnIndex($row) {
        return lambda($row, r => r?.["columnIndex"] ?? null);
      },
      number($row) {
        return lambda($row, r => r?.["number"] ?? null);
      },
      projectId: MoveTaskPayload_projectId_plan,
      taskId: MoveTaskPayload_taskId_plan
    }
  },
  MyCalendarFeedStatus: {
    plans: {
      createdAt: WebhookEndpointInfo_createdAt_plan,
      enabled: WebhookEndpointInfo_enabled_plan,
      lastUsedAt: ApiTokenInfo_lastUsedAt_plan
    }
  },
  NotificationPreference: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      emailTaskAssigned($record) {
        return $record.get("email_task_assigned");
      },
      emailTaskComment($record) {
        return $record.get("email_task_comment");
      },
      emailTaskMention($record) {
        return $record.get("email_task_mention");
      },
      emailTaskMoved($record) {
        return $record.get("email_task_moved");
      },
      id($parent) {
        const specifier = nodeIdHandler_NotificationPreference.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_NotificationPreference.codec.name].encode);
      },
      rowId: Task_rowIdPlan,
      taskAssignedCadence($record) {
        return $record.get("task_assigned_cadence");
      },
      updatedAt: Assignee_updatedAtPlan,
      user: Assignee_userPlan,
      userId: Assignee_userIdPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of notification_preferenceUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_notification_preferencePgResource.get(spec);
    }
  },
  NotificationPreferenceAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  NotificationPreferenceConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  NotificationPreferenceDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      emailTaskAssigned($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "email_task_assigned", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      emailTaskComment($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "email_task_comment", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      emailTaskMention($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "email_task_mention", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      emailTaskMoved($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "email_task_moved", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      taskAssignedCadence($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "task_assigned_cadence", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      userId: AssigneeDistinctCountAggregates_userIdPlan
    }
  },
  Post: {
    assertStep: assertPgClassSingleStep,
    plans: {
      attachments: {
        plan($record) {
          const $records = spec_resource_attachmentPgResource.find({
            post_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      author: Task_authorPlan,
      authorId: Task_authorIdPlan,
      createdAt: Assignee_createdAtPlan,
      emojis: {
        plan($record) {
          const $records = spec_resource_emojiPgResource.find({
            post_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      id($parent) {
        const specifier = nodeIdHandler_Post.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Post.codec.name].encode);
      },
      rowId: Task_rowIdPlan,
      task: Assignee_taskPlan,
      taskId: Assignee_taskIdPlan,
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of postUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_postPgResource.get(spec);
    }
  },
  PostAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  PostConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  PostDistinctCountAggregates: {
    plans: {
      authorId: AttachmentDistinctCountAggregates_authorIdPlan,
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      description: PostDistinctCountAggregates_descriptionPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      taskId: AssigneeDistinctCountAggregates_taskIdPlan,
      title: PostDistinctCountAggregates_titlePlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  Project: {
    assertStep: assertPgClassSingleStep,
    plans: {
      columnIndex: Task_columnIndexPlan,
      columns: {
        plan($record) {
          const $records = spec_resource_columnPgResource.find({
            project_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_Project.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Project.codec.name].encode);
      },
      imageLqip($record) {
        return $record.get("image_lqip");
      },
      isPublic($record) {
        return $record.get("is_public");
      },
      labels: {
        plan($record) {
          const $records = spec_resource_labelPgResource.find({
            project_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      nextTaskNumber($record) {
        return $record.get("next_task_number");
      },
      organizationId: Attachment_organizationIdPlan,
      projectColumn($record) {
        return spec_resource_project_columnPgResource.get({
          id: $record.get("project_column_id")
        });
      },
      projectColumnId($record) {
        return $record.get("project_column_id");
      },
      projectLinks: {
        plan($record) {
          const $records = spec_resource_project_linkPgResource.find({
            project_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      projectProjectLabels: {
        plan($record) {
          const $records = spec_resource_project_project_labelPgResource.find({
            project_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      rowId: Task_rowIdPlan,
      tasks: {
        plan($record) {
          const $records = spec_resource_taskPgResource.find({
            project_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      updatedAt: Assignee_updatedAtPlan,
      userPreferences: {
        plan($record) {
          const $records = spec_resource_user_preferencePgResource.find({
            project_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      }
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of projectUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_projectPgResource.get(spec);
    }
  },
  ProjectAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      average: pgAggregatesPlanAggregates,
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan,
      max: pgAggregatesPlanAggregates,
      min: pgAggregatesPlanAggregates,
      stddevPopulation: pgAggregatesPlanAggregates,
      stddevSample: pgAggregatesPlanAggregates,
      sum: pgAggregatesPlanAggregates,
      variancePopulation: pgAggregatesPlanAggregates,
      varianceSample: pgAggregatesPlanAggregates
    }
  },
  ProjectAverageAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      }
    }
  },
  ProjectColumn: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_ProjectColumn.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_ProjectColumn.codec.name].encode);
      },
      organizationId: Attachment_organizationIdPlan,
      projects: {
        plan($record) {
          const $records = spec_resource_projectPgResource.find({
            project_column_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of project_columnUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_project_columnPgResource.get(spec);
    }
  },
  ProjectColumnAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  ProjectColumnConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  ProjectColumnDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      icon: ColumnDistinctCountAggregates_iconPlan,
      index: ColumnDistinctCountAggregates_indexPlan,
      organizationId: AttachmentDistinctCountAggregates_organizationIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      title: PostDistinctCountAggregates_titlePlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  ProjectConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  ProjectDistinctCountAggregates: {
    plans: {
      background($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.jsonb, "background", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      color($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.varchar, "color", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      columnIndex: TaskDistinctCountAggregates_columnIndexPlan,
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      description: PostDistinctCountAggregates_descriptionPlan,
      image($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "image", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      imageLqip($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "image_lqip", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      isPublic($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "is_public", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      name: ProjectDistinctCountAggregates_namePlan,
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      organizationId: AttachmentDistinctCountAggregates_organizationIdPlan,
      prefix($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.varchar, "prefix", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      projectColumnId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "project_column_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      slug($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "slug", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  ProjectLabel: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_ProjectLabel.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_ProjectLabel.codec.name].encode);
      },
      organizationId: Attachment_organizationIdPlan,
      projectProjectLabels: {
        plan($record) {
          const $records = spec_resource_project_project_labelPgResource.find({
            project_label_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of project_labelUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_project_labelPgResource.get(spec);
    }
  },
  ProjectLabelAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  ProjectLabelConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  ProjectLabelDistinctCountAggregates: {
    plans: {
      color: LabelDistinctCountAggregates_colorPlan,
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      icon: ColumnDistinctCountAggregates_iconPlan,
      name: ProjectDistinctCountAggregates_namePlan,
      organizationId: AttachmentDistinctCountAggregates_organizationIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  ProjectLink: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_ProjectLink.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_ProjectLink.codec.name].encode);
      },
      project: Task_projectPlan,
      projectId: Task_projectIdPlan,
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of project_linkUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_project_linkPgResource.get(spec);
    }
  },
  ProjectLinkAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      average: pgAggregatesPlanAggregates,
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan,
      max: pgAggregatesPlanAggregates,
      min: pgAggregatesPlanAggregates,
      stddevPopulation: pgAggregatesPlanAggregates,
      stddevSample: pgAggregatesPlanAggregates,
      sum: pgAggregatesPlanAggregates,
      variancePopulation: pgAggregatesPlanAggregates,
      varianceSample: pgAggregatesPlanAggregates
    }
  },
  ProjectLinkAverageAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      }
    }
  },
  ProjectLinkConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  ProjectLinkDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      projectId: TaskDistinctCountAggregates_projectIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      title: PostDistinctCountAggregates_titlePlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      url: AttachmentDistinctCountAggregates_urlPlan
    }
  },
  ProjectLinkMaxAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      }
    }
  },
  ProjectLinkMinAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      }
    }
  },
  ProjectLinkStddevPopulationAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      }
    }
  },
  ProjectLinkStddevSampleAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      }
    }
  },
  ProjectLinkSumAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      }
    }
  },
  ProjectLinkVariancePopulationAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      }
    }
  },
  ProjectLinkVarianceSampleAggregates: {
    plans: {
      order($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "order", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      }
    }
  },
  ProjectMaxAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      }
    }
  },
  ProjectMinAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      }
    }
  },
  ProjectProductGrant: {
    plans: {
      columnTitle($row) {
        return lambda($row, r => r?.["columnTitle"] ?? null);
      },
      createdAt: WebhookEndpointInfo_createdAt_plan,
      id: MoveTaskPayload_taskId_plan,
      product($row) {
        return lambda($row, r => r?.["product"] ?? null);
      },
      productName($row) {
        return lambda($row, r => r?.["productName"] ?? null);
      }
    }
  },
  ProjectProjectLabel: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_ProjectProjectLabel.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_ProjectProjectLabel.codec.name].encode);
      },
      project: Task_projectPlan,
      projectId: Task_projectIdPlan,
      projectLabel($record) {
        return spec_resource_project_labelPgResource.get({
          id: $record.get("project_label_id")
        });
      },
      projectLabelId($record) {
        return $record.get("project_label_id");
      }
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of project_project_labelUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_project_project_labelPgResource.get(spec);
    }
  },
  ProjectProjectLabelAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  ProjectProjectLabelConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  ProjectProjectLabelDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      projectId: TaskDistinctCountAggregates_projectIdPlan,
      projectLabelId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "project_label_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      }
    }
  },
  ProjectStddevPopulationAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      }
    }
  },
  ProjectStddevSampleAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      }
    }
  },
  ProjectSumAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      }
    }
  },
  ProjectVariancePopulationAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      }
    }
  },
  ProjectVarianceSampleAggregates: {
    plans: {
      nextTaskNumber($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "next_task_number", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      }
    }
  },
  RevokeApiTokenPayload: {
    plans: {
      id: MoveTaskPayload_taskId_plan,
      revoked: RevokeApiTokenPayload_revoked_plan
    }
  },
  RevokeCalendarFeedTokenPayload: {
    plans: {
      projectId: MoveTaskPayload_projectId_plan,
      revoked: RevokeApiTokenPayload_revoked_plan
    }
  },
  RevokeMyCalendarFeedTokenPayload: {
    plans: {
      revoked: RevokeApiTokenPayload_revoked_plan
    }
  },
  RevokeProductProjectGrantPayload: {
    plans: {
      id: MoveTaskPayload_taskId_plan,
      revoked: RevokeApiTokenPayload_revoked_plan
    }
  },
  RotateWebhookEndpointSecretPayload: {
    plans: {
      id: MoveTaskPayload_taskId_plan,
      secret: CreateWebhookEndpointPayload_secret_plan
    }
  },
  Setting: {
    assertStep: assertPgClassSingleStep,
    plans: {
      billingAccountId($record) {
        return $record.get("billing_account_id");
      },
      createdAt: Assignee_createdAtPlan,
      deletedAt: Assignee_deletedAtPlan,
      deletionReason($record) {
        return $record.get("deletion_reason");
      },
      id($parent) {
        const specifier = nodeIdHandler_Setting.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Setting.codec.name].encode);
      },
      organizationId: Attachment_organizationIdPlan,
      rowId: Task_rowIdPlan,
      subscriptionId($record) {
        return $record.get("subscription_id");
      },
      updatedAt: Assignee_updatedAtPlan,
      viewMode: UserPreference_viewModePlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of settingsUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_settingsPgResource.get(spec);
    }
  },
  SettingAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  SettingConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  SettingDistinctCountAggregates: {
    plans: {
      billingAccountId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "billing_account_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      deletedAt($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.timestamp, "deleted_at", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      deletionReason($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "deletion_reason", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      organizationId: AttachmentDistinctCountAggregates_organizationIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      subscriptionId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "subscription_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      viewMode: UserPreferenceDistinctCountAggregates_viewModePlan
    }
  },
  Task: {
    assertStep: assertPgClassSingleStep,
    plans: {
      assignees: {
        plan($record) {
          const $records = spec_resource_assigneePgResource.find({
            task_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      attachments: {
        plan($record) {
          const $records = spec_resource_attachmentPgResource.find({
            task_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      author: Task_authorPlan,
      authorId: Task_authorIdPlan,
      column($record) {
        return spec_resource_columnPgResource.get({
          id: $record.get("column_id")
        });
      },
      columnId($record) {
        return $record.get("column_id");
      },
      columnIndex: Task_columnIndexPlan,
      createdAt: Assignee_createdAtPlan,
      dueDate($record) {
        return $record.get("due_date");
      },
      dueHasTime($record) {
        return $record.get("due_has_time");
      },
      id($parent) {
        const specifier = nodeIdHandler_Task.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_Task.codec.name].encode);
      },
      posts: {
        plan($record) {
          const $records = spec_resource_postPgResource.find({
            task_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      project: Task_projectPlan,
      projectId: Task_projectIdPlan,
      rowId: Task_rowIdPlan,
      taskLabels: {
        plan($record) {
          const $records = spec_resource_task_labelPgResource.find({
            task_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of taskUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_taskPgResource.get(spec);
    }
  },
  TaskActivityEntry: {
    plans: {
      action($entry) {
        return lambda($entry, e => e?.["action"] ?? null);
      },
      actorName($entry) {
        return lambda($entry, e => e?.["actorName"] ?? null);
      },
      detail($entry) {
        return lambda($entry, e => e?.["detail"] ?? null);
      },
      id($entry) {
        return lambda($entry, e => e?.["id"] ?? null);
      },
      occurredAt($entry) {
        return lambda($entry, e => e?.["occurredAt"] ?? null);
      },
      relativeTime($entry) {
        return lambda($entry, e => e?.["relativeTime"] ?? null);
      },
      summary($entry) {
        return lambda($entry, e => e?.["summary"] ?? null);
      }
    }
  },
  TaskAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      average: pgAggregatesPlanAggregates,
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan,
      max: pgAggregatesPlanAggregates,
      min: pgAggregatesPlanAggregates,
      stddevPopulation: pgAggregatesPlanAggregates,
      stddevSample: pgAggregatesPlanAggregates,
      sum: pgAggregatesPlanAggregates,
      variancePopulation: pgAggregatesPlanAggregates,
      varianceSample: pgAggregatesPlanAggregates
    }
  },
  TaskAverageAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      }
    }
  },
  TaskConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  TaskDistinctCountAggregates: {
    plans: {
      authorId: AttachmentDistinctCountAggregates_authorIdPlan,
      columnId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "column_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      columnIndex: TaskDistinctCountAggregates_columnIndexPlan,
      content($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "content", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      description: PostDistinctCountAggregates_descriptionPlan,
      dueDate($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.timestamptz, "due_date", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      dueHasTime($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.boolean, "due_has_time", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      priority($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.varchar, "priority", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      projectId: TaskDistinctCountAggregates_projectIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  TaskLabel: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      id($parent) {
        const specifier = nodeIdHandler_TaskLabel.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_TaskLabel.codec.name].encode);
      },
      label($record) {
        return spec_resource_labelPgResource.get({
          id: $record.get("label_id")
        });
      },
      labelId($record) {
        return $record.get("label_id");
      },
      task: Assignee_taskPlan,
      taskId: Assignee_taskIdPlan,
      updatedAt: Assignee_updatedAtPlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of task_labelUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_task_labelPgResource.get(spec);
    }
  },
  TaskLabelAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  TaskLabelConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  TaskLabelDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      labelId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "label_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      taskId: AssigneeDistinctCountAggregates_taskIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  TaskMaxAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      }
    }
  },
  TaskMinAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      }
    }
  },
  TaskStddevPopulationAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      }
    }
  },
  TaskStddevSampleAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      }
    }
  },
  TaskSumAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      }
    }
  },
  TaskVariancePopulationAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      }
    }
  },
  TaskVarianceSampleAggregates: {
    plans: {
      number($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "number", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      }
    }
  },
  UpdateColumnPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      column: planCreatePayloadResult,
      columnEdge: CreateColumnPayload_columnEdgePlan,
      query: queryPlan
    }
  },
  UpdateEmojiPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      emoji: planCreatePayloadResult,
      emojiEdge: CreateEmojiPayload_emojiEdgePlan,
      query: queryPlan
    }
  },
  UpdateLabelPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      label: planCreatePayloadResult,
      labelEdge: CreateLabelPayload_labelEdgePlan,
      query: queryPlan
    }
  },
  UpdateNotificationPreferencePayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      notificationPreference: planCreatePayloadResult,
      notificationPreferenceEdge: CreateNotificationPreferencePayload_notificationPreferenceEdgePlan,
      query: queryPlan
    }
  },
  UpdatePostPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      post: planCreatePayloadResult,
      postEdge: CreatePostPayload_postEdgePlan,
      query: queryPlan
    }
  },
  UpdateProjectColumnPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      projectColumn: planCreatePayloadResult,
      projectColumnEdge: CreateProjectColumnPayload_projectColumnEdgePlan,
      query: queryPlan
    }
  },
  UpdateProjectLinkPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      projectLink: planCreatePayloadResult,
      projectLinkEdge: CreateProjectLinkPayload_projectLinkEdgePlan,
      query: queryPlan
    }
  },
  UpdateProjectPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      project: planCreatePayloadResult,
      projectEdge: CreateProjectPayload_projectEdgePlan,
      query: queryPlan
    }
  },
  UpdateSettingPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      setting: planCreatePayloadResult,
      settingEdge($mutation, fieldArgs) {
        return pgMutationPayloadEdge(spec_resource_settingsPgResource, settingsUniques[0].attributes, $mutation, fieldArgs);
      }
    }
  },
  UpdateTaskPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      task: planCreatePayloadResult,
      taskEdge: CreateTaskPayload_taskEdgePlan
    }
  },
  UpdateUserPayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      user: planCreatePayloadResult,
      userEdge: CreateUserPayload_userEdgePlan
    }
  },
  UpdateUserPreferencePayload: {
    assertStep: ObjectStep,
    plans: {
      clientMutationId: getClientMutationIdForCreatePlan,
      query: queryPlan,
      userPreference: planCreatePayloadResult,
      userPreferenceEdge: CreateUserPreferencePayload_userPreferenceEdgePlan
    }
  },
  User: {
    assertStep: assertPgClassSingleStep,
    plans: {
      assignees: {
        plan($record) {
          const $records = spec_resource_assigneePgResource.find({
            user_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      authoredAttachments: {
        plan($record) {
          const $records = spec_resource_attachmentPgResource.find({
            author_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      authoredPosts: {
        plan($record) {
          const $records = spec_resource_postPgResource.find({
            author_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      authoredTasks: {
        plan($record) {
          const $records = spec_resource_taskPgResource.find({
            author_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      avatarUrl($record) {
        return $record.get("avatar_url");
      },
      createdAt: Assignee_createdAtPlan,
      emojis: {
        plan($record) {
          const $records = spec_resource_emojiPgResource.find({
            user_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      },
      id($parent) {
        const specifier = nodeIdHandler_User.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_User.codec.name].encode);
      },
      identityProviderId($record) {
        return $record.get("identity_provider_id");
      },
      notificationPreference($record) {
        return spec_resource_notification_preferencePgResource.get({
          user_id: $record.get("id")
        });
      },
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan,
      userPreferences: {
        plan($record) {
          const $records = spec_resource_user_preferencePgResource.find({
            user_id: $record.get("id")
          });
          return connection($records);
        },
        args: {
          first: applyFirstArg,
          last: applyLastArg,
          offset: applyOffsetArg,
          before: applyBeforeArg,
          after: applyAfterArg,
          condition: applyConditionArgToConnection,
          filter: Task_assigneesfilterApplyPlan,
          orderBy: applyOrderByArgToConnection
        }
      }
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of userUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_userPgResource.get(spec);
    }
  },
  UserAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan
    }
  },
  UserConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  UserDistinctCountAggregates: {
    plans: {
      avatarUrl($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.text, "avatar_url", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      identityProviderId($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.uuid, "identity_provider_id", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      name: ProjectDistinctCountAggregates_namePlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan
    }
  },
  UserPreference: {
    assertStep: assertPgClassSingleStep,
    plans: {
      createdAt: Assignee_createdAtPlan,
      hiddenColumnIds($record) {
        return $record.get("hidden_column_ids");
      },
      id($parent) {
        const specifier = nodeIdHandler_UserPreference.plan($parent);
        return lambda(specifier, nodeIdCodecs[nodeIdHandler_UserPreference.codec.name].encode);
      },
      pinOrder($record) {
        return $record.get("pin_order");
      },
      project: Task_projectPlan,
      projectId: Task_projectIdPlan,
      rowId: Task_rowIdPlan,
      updatedAt: Assignee_updatedAtPlan,
      user: Assignee_userPlan,
      userId: Assignee_userIdPlan,
      viewMode: UserPreference_viewModePlan
    },
    planType($specifier) {
      const spec = Object.create(null);
      for (const pkCol of user_preferenceUniques[0].attributes) spec[pkCol] = get2($specifier, pkCol);
      return spec_resource_user_preferencePgResource.get(spec);
    }
  },
  UserPreferenceAggregates: {
    assertStep: assertPgClassSingleStep,
    plans: {
      average: pgAggregatesPlanAggregates,
      distinctCount: pgAggregatesPlanAggregates,
      keys: AssigneeAggregates_keysPlan,
      max: pgAggregatesPlanAggregates,
      min: pgAggregatesPlanAggregates,
      stddevPopulation: pgAggregatesPlanAggregates,
      stddevSample: pgAggregatesPlanAggregates,
      sum: pgAggregatesPlanAggregates,
      variancePopulation: pgAggregatesPlanAggregates,
      varianceSample: pgAggregatesPlanAggregates
    }
  },
  UserPreferenceAverageAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.numeric, pgAggregateSpec_average, $pgSelectSingle);
      }
    }
  },
  UserPreferenceConnection: {
    assertStep: ConnectionStep,
    plans: {
      aggregates: pgAggregatesCloneSubplanWithoutPaginationSingle,
      groupedAggregates: {
        plan: pgAggregateCloneSubplanWithoutPaginationAsAggregate,
        args: {
          groupBy: pgAggregatesApplyGroupedAggregate,
          having: pgAggregatesApplyConditionsToGroupedAggregates
        }
      },
      totalCount: totalCountConnectionPlan
    }
  },
  UserPreferenceDistinctCountAggregates: {
    plans: {
      createdAt: AssigneeDistinctCountAggregates_createdAtPlan,
      hiddenColumnIds($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(LIST_TYPES.text, "hidden_column_ids", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.bigint, pgAggregateSpec_distinctCount, $pgSelectSingle);
      },
      projectId: TaskDistinctCountAggregates_projectIdPlan,
      rowId: EmojiDistinctCountAggregates_rowIdPlan,
      updatedAt: AssigneeDistinctCountAggregates_updatedAtPlan,
      userId: AssigneeDistinctCountAggregates_userIdPlan,
      viewMode: UserPreferenceDistinctCountAggregates_viewModePlan
    }
  },
  UserPreferenceMaxAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.int, pgAggregateSpec_max, $pgSelectSingle);
      }
    }
  },
  UserPreferenceMinAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.int, pgAggregateSpec_min, $pgSelectSingle);
      }
    }
  },
  UserPreferenceStddevPopulationAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.numeric, pgAggregateSpec_stddevPopulation, $pgSelectSingle);
      }
    }
  },
  UserPreferenceStddevSampleAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.numeric, pgAggregateSpec_stddevSample, $pgSelectSingle);
      }
    }
  },
  UserPreferenceSumAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.bigint, pgAggregateSpec_sum, $pgSelectSingle);
      }
    }
  },
  UserPreferenceVariancePopulationAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.numeric, pgAggregateSpec_variancePopulation, $pgSelectSingle);
      }
    }
  },
  UserPreferenceVarianceSampleAggregates: {
    plans: {
      pinOrder($pgSelectSingle) {
        return pgAggregatesPlanAggregateAttribute(TYPES.int, "pin_order", TYPES.numeric, pgAggregateSpec_varianceSample, $pgSelectSingle);
      }
    }
  },
  Viewer: {
    plans: {
      name: Viewer_name_plan,
      rowId: Viewer_rowId_plan
    }
  },
  ViewerWorkspace: {
    plans: {
      id: Viewer_rowId_plan,
      name: Viewer_name_plan,
      slug($value) {
        return lambda($value, value => value?.["slug"] ?? null);
      }
    }
  },
  WebhookEndpointInfo: {
    plans: {
      createdAt: WebhookEndpointInfo_createdAt_plan,
      enabled: WebhookEndpointInfo_enabled_plan,
      eventTypes($row) {
        return lambda($row, r => r?.["eventTypes"] ?? null);
      },
      id: MoveTaskPayload_taskId_plan,
      url: WebhookEndpointInfo_url_plan
    }
  }
};
export const interfaces = {
  Node: {
    planType($nodeId) {
      const $specifier = decodeNodeId($nodeId);
      return {
        $__typename: lambda($specifier, findTypeNameMatch, !0),
        planForType(type) {
          const spec = nodeIdHandlerByTypeName[type.name];
          if (spec) return spec.get(spec.getSpec(access($specifier, [spec.codec.name])));else throw Error(`Failed to find handler for ${type.name}`);
        }
      };
    }
  }
};
export const inputObjects = {
  AssigneeAggregatesFilter: {
    plans: {
      distinctCount: AssigneeAggregatesFilter_distinctCountApply,
      filter: filterApply
    }
  },
  AssigneeCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      deletedAt($condition, val) {
        return applyAttributeCondition("deleted_at", TYPES.timestamptz, $condition, val);
      },
      taskId: AssigneeCondition_taskIdApply,
      updatedAt: AssigneeCondition_updatedAtApply,
      user(condition, nodeId) {
        return pgConditionApplyNodeId(getIdentifiers_user, localAttributeCodecs_assignee_userByMyUserId, registryConfig.pgRelations.assignee.userByMyUserId.localAttributes, "User", condition, nodeId);
      },
      userId: AssigneeCondition_userIdApply
    }
  },
  AssigneeDistinctCountAggregateFilter: {
    plans: {
      createdAt: AssigneeDistinctCountAggregateFilter_createdAtApply,
      deletedAt($parent, input) {
        return pgAggregateApplyAttributeOrder("deleted_at", TYPES.bigint, TYPES.timestamptz, $parent, input);
      },
      taskId: AssigneeDistinctCountAggregateFilter_taskIdApply,
      updatedAt: AssigneeDistinctCountAggregateFilter_updatedAtApply,
      userId($parent, input) {
        return pgAggregateApplyAttributeOrder("user_id", TYPES.bigint, TYPES.uuid, $parent, input);
      }
    }
  },
  AssigneeFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_assignee.attributes.created_at, queryBuilder, value);
      },
      deletedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("deletedAt", "deleted_at", spec_assignee.attributes.deleted_at, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      taskId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("taskId", "task_id", spec_assignee.attributes.task_id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_assignee.attributes.updated_at, queryBuilder, value);
      },
      user($where, value) {
        return pgConnectionFilterApplySingleRelation(spec_resource_userPgResource, userIdentifier, registryConfig.pgRelations.assignee.userByMyUserId.localAttributes, registryConfig.pgRelations.assignee.userByMyUserId.remoteAttributes, $where, value);
      },
      userId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("userId", "user_id", spec_assignee.attributes.user_id, queryBuilder, value);
      }
    }
  },
  AssigneeHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  AssigneeHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_assignee.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_assignee.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_assignee.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  AssigneeInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      deletedAt(obj, val, info) {
        obj.set("deleted_at", bakedInputRuntime(info.schema, info.field.type, val));
      },
      taskId: AssigneeInput_taskIdApply,
      updatedAt: AssigneeInput_updatedAtApply,
      userId: AssigneeInput_userIdApply
    }
  },
  AttachmentCondition: {
    plans: {
      authorId: AttachmentCondition_authorIdApply,
      createdAt: AssigneeCondition_createdAtApply,
      filename($condition, val) {
        return applyAttributeCondition("filename", TYPES.text, $condition, val);
      },
      fileSize($condition, val) {
        return applyAttributeCondition("file_size", TYPES.int, $condition, val);
      },
      height($condition, val) {
        return applyAttributeCondition("height", TYPES.int, $condition, val);
      },
      kind($condition, val) {
        return applyAttributeCondition("kind", TYPES.text, $condition, val);
      },
      mimeType($condition, val) {
        return applyAttributeCondition("mime_type", TYPES.text, $condition, val);
      },
      organizationId: AttachmentCondition_organizationIdApply,
      postId: EmojiCondition_postIdApply,
      rowId: EmojiCondition_rowIdApply,
      storageKey($condition, val) {
        return applyAttributeCondition("storage_key", TYPES.text, $condition, val);
      },
      taskId: AssigneeCondition_taskIdApply,
      updatedAt: AssigneeCondition_updatedAtApply,
      url: AttachmentCondition_urlApply,
      width($condition, val) {
        return applyAttributeCondition("width", TYPES.int, $condition, val);
      }
    }
  },
  AttachmentFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      authorId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("authorId", "author_id", spec_attachment.attributes.author_id, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_attachment.attributes.created_at, queryBuilder, value);
      },
      filename(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("filename", "filename", spec_attachment.attributes.filename, queryBuilder, value);
      },
      fileSize(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("fileSize", "file_size", spec_attachment.attributes.file_size, queryBuilder, value);
      },
      height(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("height", "height", spec_attachment.attributes.height, queryBuilder, value);
      },
      kind(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("kind", "kind", spec_attachment.attributes.kind, queryBuilder, value);
      },
      mimeType(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("mimeType", "mime_type", spec_attachment.attributes.mime_type, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      organizationId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("organizationId", "organization_id", spec_attachment.attributes.organization_id, queryBuilder, value);
      },
      postId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("postId", "post_id", spec_attachment.attributes.post_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_attachment.attributes.id, queryBuilder, value);
      },
      storageKey(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("storageKey", "storage_key", spec_attachment.attributes.storage_key, queryBuilder, value);
      },
      taskId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("taskId", "task_id", spec_attachment.attributes.task_id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_attachment.attributes.updated_at, queryBuilder, value);
      },
      url(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("url", "url", spec_attachment.attributes.url, queryBuilder, value);
      },
      width(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("width", "width", spec_attachment.attributes.width, queryBuilder, value);
      }
    }
  },
  AttachmentHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  AttachmentHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  AttachmentHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_attachment.attributes.created_at, "created_at", $having);
      },
      fileSize($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_attachment.attributes.file_size, "file_size", $having);
      },
      height($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_attachment.attributes.height, "height", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_attachment.attributes.updated_at, "updated_at", $having);
      },
      width($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_attachment.attributes.width, "width", $having);
      }
    }
  },
  BigIntFilter: {
    plans: {
      distinctFrom: pgAggregatesApply_distinctFrom,
      equalTo: pgAggregatesApply_equalTo,
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      in: pgAggregatesApply_in,
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notEqualTo: pgAggregatesApply_notEqualTo,
      notIn: pgAggregatesApply_notIn
    }
  },
  BooleanFilter: {
    plans: {
      distinctFrom: pgAggregatesApply_distinctFrom,
      equalTo: pgAggregatesApply_equalTo,
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      in: pgAggregatesApply_in,
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notEqualTo: pgAggregatesApply_notEqualTo,
      notIn: pgAggregatesApply_notIn
    }
  },
  ColumnCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      icon: ColumnCondition_iconApply,
      index: ColumnCondition_indexApply,
      isDone($condition, val) {
        return applyAttributeCondition("is_done", TYPES.boolean, $condition, val);
      },
      projectId: TaskCondition_projectIdApply,
      rowId: EmojiCondition_rowIdApply,
      title: PostCondition_titleApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  ColumnFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_column.attributes.created_at, queryBuilder, value);
      },
      icon(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("icon", "icon", spec_column.attributes.icon, queryBuilder, value);
      },
      index(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("index", "index", spec_column.attributes.index, queryBuilder, value);
      },
      isDone(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("isDone", "is_done", spec_column.attributes.is_done, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      projectId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectId", "project_id", spec_column.attributes.project_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_column.attributes.id, queryBuilder, value);
      },
      title(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("title", "title", spec_column.attributes.title, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_column.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  ColumnHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  ColumnHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_column.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_column.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ColumnInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      icon: ColumnInput_iconApply,
      index: ColumnInput_indexApply,
      isDone: ColumnInput_isDoneApply,
      projectId: ColumnInput_projectIdApply,
      rowId: ColumnInput_rowIdApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  ColumnPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      icon: ColumnInput_iconApply,
      index: ColumnInput_indexApply,
      isDone: ColumnInput_isDoneApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  CreateAssigneeInput: {
    plans: {
      assignee: applyCreateFields,
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  CreateColumnInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      column: applyCreateFields
    }
  },
  CreateEmojiInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      emoji: applyCreateFields
    }
  },
  CreateLabelInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      label: applyCreateFields
    }
  },
  CreateNotificationPreferenceInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      notificationPreference: applyCreateFields
    }
  },
  CreatePostInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      post: applyCreateFields
    }
  },
  CreateProjectColumnInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      projectColumn: applyCreateFields
    }
  },
  CreateProjectInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      project: applyCreateFields
    }
  },
  CreateProjectLinkInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      projectLink: applyCreateFields
    }
  },
  CreateTaskInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      task: applyCreateFields
    }
  },
  CreateTaskLabelInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      taskLabel: applyCreateFields
    }
  },
  CreateUserInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      user: applyCreateFields
    }
  },
  CreateUserPreferenceInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      userPreference: applyCreateFields
    }
  },
  DatetimeFilter: {
    plans: {
      distinctFrom: pgAggregatesApply_distinctFrom,
      equalTo: pgAggregatesApply_equalTo,
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      in: pgAggregatesApply_in,
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notEqualTo: pgAggregatesApply_notEqualTo,
      notIn: pgAggregatesApply_notIn
    }
  },
  DeleteAssigneeInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteColumnInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteEmojiInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteLabelInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteNotificationPreferenceInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeletePostInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteProjectColumnInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteProjectInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteProjectLinkInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteTaskInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteTaskLabelInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteUserInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  DeleteUserPreferenceInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate
    }
  },
  EmojiCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      emoji($condition, val) {
        return applyAttributeCondition("emoji", TYPES.text, $condition, val);
      },
      postId: EmojiCondition_postIdApply,
      rowId: EmojiCondition_rowIdApply,
      updatedAt: AssigneeCondition_updatedAtApply,
      userId: AssigneeCondition_userIdApply
    }
  },
  EmojiFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_emoji.attributes.created_at, queryBuilder, value);
      },
      emoji(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("emoji", "emoji", spec_emoji.attributes.emoji, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      postId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("postId", "post_id", spec_emoji.attributes.post_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_emoji.attributes.id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_emoji.attributes.updated_at, queryBuilder, value);
      },
      userId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("userId", "user_id", spec_emoji.attributes.user_id, queryBuilder, value);
      }
    }
  },
  EmojiHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  EmojiHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_emoji.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_emoji.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  EmojiInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      emoji: EmojiInput_emojiApply,
      postId(obj, val, info) {
        obj.set("post_id", bakedInputRuntime(info.schema, info.field.type, val));
      },
      rowId: ColumnInput_rowIdApply,
      updatedAt: AssigneeInput_updatedAtApply,
      userId: AssigneeInput_userIdApply
    }
  },
  EmojiPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      emoji: EmojiInput_emojiApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  HavingDatetimeFilter: {
    plans: {
      equalTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.timestamptz, infix, $booleanFilter, input);
      },
      greaterThan($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.timestamptz, infix3, $booleanFilter, input);
      },
      greaterThanOrEqualTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.timestamptz, infix4, $booleanFilter, input);
      },
      lessThan($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.timestamptz, infix5, $booleanFilter, input);
      },
      lessThanOrEqualTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.timestamptz, infix6, $booleanFilter, input);
      },
      notEqualTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.timestamptz, infix2, $booleanFilter, input);
      }
    }
  },
  HavingIntFilter: {
    plans: {
      equalTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.int, infix, $booleanFilter, input);
      },
      greaterThan($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.int, infix3, $booleanFilter, input);
      },
      greaterThanOrEqualTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.int, infix4, $booleanFilter, input);
      },
      lessThan($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.int, infix5, $booleanFilter, input);
      },
      lessThanOrEqualTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.int, infix6, $booleanFilter, input);
      },
      notEqualTo($booleanFilter, input) {
        return pgAggregatesApplyHavingBinaryOperation(TYPES.int, infix2, $booleanFilter, input);
      }
    }
  },
  IntFilter: {
    plans: {
      distinctFrom: pgAggregatesApply_distinctFrom,
      equalTo: pgAggregatesApply_equalTo,
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      in: pgAggregatesApply_in,
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notEqualTo: pgAggregatesApply_notEqualTo,
      notIn: pgAggregatesApply_notIn
    }
  },
  LabelCondition: {
    plans: {
      color: LabelCondition_colorApply,
      createdAt: AssigneeCondition_createdAtApply,
      icon: ColumnCondition_iconApply,
      name: ProjectCondition_nameApply,
      organizationId: AttachmentCondition_organizationIdApply,
      projectId: TaskCondition_projectIdApply,
      rowId: EmojiCondition_rowIdApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  LabelFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      color(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("color", "color", spec_label.attributes.color, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_label.attributes.created_at, queryBuilder, value);
      },
      icon(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("icon", "icon", spec_label.attributes.icon, queryBuilder, value);
      },
      name(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("name", "name", spec_label.attributes.name, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      organizationId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("organizationId", "organization_id", spec_label.attributes.organization_id, queryBuilder, value);
      },
      projectId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectId", "project_id", spec_label.attributes.project_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_label.attributes.id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_label.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  LabelHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  LabelHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_label.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_label.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  LabelInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      color: LabelInput_colorApply,
      createdAt: AssigneeInput_createdAtApply,
      icon: ColumnInput_iconApply,
      name: LabelInput_nameApply,
      organizationId: LabelInput_organizationIdApply,
      projectId: ColumnInput_projectIdApply,
      rowId: ColumnInput_rowIdApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  LabelPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      color: LabelInput_colorApply,
      createdAt: AssigneeInput_createdAtApply,
      icon: ColumnInput_iconApply,
      name: LabelInput_nameApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  NotificationPreferenceCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      emailTaskAssigned($condition, val) {
        return applyAttributeCondition("email_task_assigned", TYPES.boolean, $condition, val);
      },
      emailTaskComment($condition, val) {
        return applyAttributeCondition("email_task_comment", TYPES.boolean, $condition, val);
      },
      emailTaskMention($condition, val) {
        return applyAttributeCondition("email_task_mention", TYPES.boolean, $condition, val);
      },
      emailTaskMoved($condition, val) {
        return applyAttributeCondition("email_task_moved", TYPES.boolean, $condition, val);
      },
      rowId: EmojiCondition_rowIdApply,
      taskAssignedCadence($condition, val) {
        return applyAttributeCondition("task_assigned_cadence", TYPES.text, $condition, val);
      },
      updatedAt: AssigneeCondition_updatedAtApply,
      userId: AssigneeCondition_userIdApply
    }
  },
  NotificationPreferenceFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_notificationPreference.attributes.created_at, queryBuilder, value);
      },
      emailTaskAssigned(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("emailTaskAssigned", "email_task_assigned", spec_notificationPreference.attributes.email_task_assigned, queryBuilder, value);
      },
      emailTaskComment(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("emailTaskComment", "email_task_comment", spec_notificationPreference.attributes.email_task_comment, queryBuilder, value);
      },
      emailTaskMention(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("emailTaskMention", "email_task_mention", spec_notificationPreference.attributes.email_task_mention, queryBuilder, value);
      },
      emailTaskMoved(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("emailTaskMoved", "email_task_moved", spec_notificationPreference.attributes.email_task_moved, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_notificationPreference.attributes.id, queryBuilder, value);
      },
      taskAssignedCadence(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("taskAssignedCadence", "task_assigned_cadence", spec_notificationPreference.attributes.task_assigned_cadence, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_notificationPreference.attributes.updated_at, queryBuilder, value);
      },
      userId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("userId", "user_id", spec_notificationPreference.attributes.user_id, queryBuilder, value);
      }
    }
  },
  NotificationPreferenceHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  NotificationPreferenceHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_notificationPreference.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_notificationPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  NotificationPreferenceInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      emailTaskAssigned: NotificationPreferenceInput_emailTaskAssignedApply,
      emailTaskComment: NotificationPreferenceInput_emailTaskCommentApply,
      emailTaskMention: NotificationPreferenceInput_emailTaskMentionApply,
      emailTaskMoved: NotificationPreferenceInput_emailTaskMovedApply,
      rowId: ColumnInput_rowIdApply,
      taskAssignedCadence: NotificationPreferenceInput_taskAssignedCadenceApply,
      updatedAt: AssigneeInput_updatedAtApply,
      userId: AssigneeInput_userIdApply
    }
  },
  NotificationPreferencePatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      emailTaskAssigned: NotificationPreferenceInput_emailTaskAssignedApply,
      emailTaskComment: NotificationPreferenceInput_emailTaskCommentApply,
      emailTaskMention: NotificationPreferenceInput_emailTaskMentionApply,
      emailTaskMoved: NotificationPreferenceInput_emailTaskMovedApply,
      taskAssignedCadence: NotificationPreferenceInput_taskAssignedCadenceApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  PostCondition: {
    plans: {
      authorId: AttachmentCondition_authorIdApply,
      createdAt: AssigneeCondition_createdAtApply,
      description: PostCondition_descriptionApply,
      rowId: EmojiCondition_rowIdApply,
      taskId: AssigneeCondition_taskIdApply,
      title: PostCondition_titleApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  PostFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      authorId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("authorId", "author_id", spec_post.attributes.author_id, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_post.attributes.created_at, queryBuilder, value);
      },
      description(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("description", "description", spec_post.attributes.description, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_post.attributes.id, queryBuilder, value);
      },
      taskId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("taskId", "task_id", spec_post.attributes.task_id, queryBuilder, value);
      },
      title(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("title", "title", spec_post.attributes.title, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_post.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  PostHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  PostHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_post.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_post.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  PostInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      authorId: PostInput_authorIdApply,
      createdAt: AssigneeInput_createdAtApply,
      description: PostInput_descriptionApply,
      rowId: ColumnInput_rowIdApply,
      taskId: AssigneeInput_taskIdApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  PostPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      description: PostInput_descriptionApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  ProjectColumnCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      icon: ColumnCondition_iconApply,
      index: ColumnCondition_indexApply,
      organizationId: AttachmentCondition_organizationIdApply,
      rowId: EmojiCondition_rowIdApply,
      title: PostCondition_titleApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  ProjectColumnFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_projectColumn.attributes.created_at, queryBuilder, value);
      },
      icon(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("icon", "icon", spec_projectColumn.attributes.icon, queryBuilder, value);
      },
      index(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("index", "index", spec_projectColumn.attributes.index, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      organizationId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("organizationId", "organization_id", spec_projectColumn.attributes.organization_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_projectColumn.attributes.id, queryBuilder, value);
      },
      title(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("title", "title", spec_projectColumn.attributes.title, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_projectColumn.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  ProjectColumnHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  ProjectColumnHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectColumn.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectColumn.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectColumnInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      icon: ColumnInput_iconApply,
      index: ColumnInput_indexApply,
      organizationId: LabelInput_organizationIdApply,
      rowId: ColumnInput_rowIdApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  ProjectColumnPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      icon: ColumnInput_iconApply,
      index: ColumnInput_indexApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  ProjectCondition: {
    plans: {
      color($condition, val) {
        return applyAttributeCondition("color", TYPES.varchar, $condition, val);
      },
      columnIndex: TaskCondition_columnIndexApply,
      createdAt: AssigneeCondition_createdAtApply,
      description: PostCondition_descriptionApply,
      image($condition, val) {
        return applyAttributeCondition("image", TYPES.text, $condition, val);
      },
      imageLqip($condition, val) {
        return applyAttributeCondition("image_lqip", TYPES.text, $condition, val);
      },
      isPublic($condition, val) {
        return applyAttributeCondition("is_public", TYPES.boolean, $condition, val);
      },
      name: ProjectCondition_nameApply,
      nextTaskNumber($condition, val) {
        return applyAttributeCondition("next_task_number", TYPES.int, $condition, val);
      },
      organizationId: AttachmentCondition_organizationIdApply,
      prefix($condition, val) {
        return applyAttributeCondition("prefix", TYPES.varchar, $condition, val);
      },
      projectColumnId($condition, val) {
        return applyAttributeCondition("project_column_id", TYPES.uuid, $condition, val);
      },
      rowId: EmojiCondition_rowIdApply,
      slug($condition, val) {
        return applyAttributeCondition("slug", TYPES.text, $condition, val);
      },
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  ProjectFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      color(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("color", "color", spec_project.attributes.color, queryBuilder, value);
      },
      columnIndex(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("columnIndex", "column_index", spec_project.attributes.column_index, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_project.attributes.created_at, queryBuilder, value);
      },
      description(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("description", "description", spec_project.attributes.description, queryBuilder, value);
      },
      image(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("image", "image", spec_project.attributes.image, queryBuilder, value);
      },
      imageLqip(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("imageLqip", "image_lqip", spec_project.attributes.image_lqip, queryBuilder, value);
      },
      isPublic(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("isPublic", "is_public", spec_project.attributes.is_public, queryBuilder, value);
      },
      name(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("name", "name", spec_project.attributes.name, queryBuilder, value);
      },
      nextTaskNumber(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("nextTaskNumber", "next_task_number", spec_project.attributes.next_task_number, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      organizationId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("organizationId", "organization_id", spec_project.attributes.organization_id, queryBuilder, value);
      },
      prefix(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("prefix", "prefix", spec_project.attributes.prefix, queryBuilder, value);
      },
      projectColumnId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectColumnId", "project_column_id", spec_project.attributes.project_column_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_project.attributes.id, queryBuilder, value);
      },
      slug(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("slug", "slug", spec_project.attributes.slug, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_project.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  ProjectHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  ProjectHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_project.attributes.created_at, "created_at", $having);
      },
      nextTaskNumber($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_project.attributes.next_task_number, "next_task_number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_project.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      background: ProjectInput_backgroundApply,
      color: LabelInput_colorApply,
      columnIndex: ProjectInput_columnIndexApply,
      createdAt: AssigneeInput_createdAtApply,
      description: PostInput_descriptionApply,
      image: ProjectInput_imageApply,
      imageLqip: ProjectInput_imageLqipApply,
      isPublic: ProjectInput_isPublicApply,
      name: LabelInput_nameApply,
      nextTaskNumber: ProjectInput_nextTaskNumberApply,
      organizationId: LabelInput_organizationIdApply,
      prefix: ProjectInput_prefixApply,
      projectColumnId: ProjectInput_projectColumnIdApply,
      rowId: ColumnInput_rowIdApply,
      slug: ProjectInput_slugApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  ProjectLabelCondition: {
    plans: {
      color: LabelCondition_colorApply,
      createdAt: AssigneeCondition_createdAtApply,
      icon: ColumnCondition_iconApply,
      name: ProjectCondition_nameApply,
      organizationId: AttachmentCondition_organizationIdApply,
      rowId: EmojiCondition_rowIdApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  ProjectLabelFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      color(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("color", "color", spec_projectLabel.attributes.color, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_projectLabel.attributes.created_at, queryBuilder, value);
      },
      icon(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("icon", "icon", spec_projectLabel.attributes.icon, queryBuilder, value);
      },
      name(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("name", "name", spec_projectLabel.attributes.name, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      organizationId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("organizationId", "organization_id", spec_projectLabel.attributes.organization_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_projectLabel.attributes.id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_projectLabel.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  ProjectLabelHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  ProjectLabelHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLabelHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      order($condition, val) {
        return applyAttributeCondition("order", TYPES.int, $condition, val);
      },
      projectId: TaskCondition_projectIdApply,
      rowId: EmojiCondition_rowIdApply,
      title: PostCondition_titleApply,
      updatedAt: AssigneeCondition_updatedAtApply,
      url: AttachmentCondition_urlApply
    }
  },
  ProjectLinkFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_projectLink.attributes.created_at, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      order(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("order", "order", spec_projectLink.attributes.order, queryBuilder, value);
      },
      projectId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectId", "project_id", spec_projectLink.attributes.project_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_projectLink.attributes.id, queryBuilder, value);
      },
      title(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("title", "title", spec_projectLink.attributes.title, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_projectLink.attributes.updated_at, queryBuilder, value);
      },
      url(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("url", "url", spec_projectLink.attributes.url, queryBuilder, value);
      }
    }
  },
  ProjectLinkHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  ProjectLinkHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectLink.attributes.created_at, "created_at", $having);
      },
      order($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectLink.attributes.order, "order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectLink.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  ProjectLinkInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      order: ProjectLinkInput_orderApply,
      projectId: ColumnInput_projectIdApply,
      rowId: ColumnInput_rowIdApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply,
      url: ProjectLinkInput_urlApply
    }
  },
  ProjectLinkPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      order: ProjectLinkInput_orderApply,
      title: ColumnInput_titleApply,
      updatedAt: AssigneeInput_updatedAtApply,
      url: ProjectLinkInput_urlApply
    }
  },
  ProjectPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      background: ProjectInput_backgroundApply,
      color: LabelInput_colorApply,
      columnIndex: ProjectInput_columnIndexApply,
      createdAt: AssigneeInput_createdAtApply,
      description: PostInput_descriptionApply,
      image: ProjectInput_imageApply,
      imageLqip: ProjectInput_imageLqipApply,
      isPublic: ProjectInput_isPublicApply,
      name: LabelInput_nameApply,
      nextTaskNumber: ProjectInput_nextTaskNumberApply,
      prefix: ProjectInput_prefixApply,
      projectColumnId: ProjectInput_projectColumnIdApply,
      slug: ProjectInput_slugApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  ProjectProjectLabelCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      projectId: TaskCondition_projectIdApply,
      projectLabelId($condition, val) {
        return applyAttributeCondition("project_label_id", TYPES.uuid, $condition, val);
      }
    }
  },
  ProjectProjectLabelFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_projectProjectLabel.attributes.created_at, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      projectId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectId", "project_id", spec_projectProjectLabel.attributes.project_id, queryBuilder, value);
      },
      projectLabelId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectLabelId", "project_label_id", spec_projectProjectLabel.attributes.project_label_id, queryBuilder, value);
      }
    }
  },
  ProjectProjectLabelHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  ProjectProjectLabelHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  ProjectProjectLabelHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_projectProjectLabel.attributes.created_at, "created_at", $having);
      }
    }
  },
  SettingCondition: {
    plans: {
      billingAccountId($condition, val) {
        return applyAttributeCondition("billing_account_id", TYPES.text, $condition, val);
      },
      createdAt: AssigneeCondition_createdAtApply,
      deletedAt($condition, val) {
        return applyAttributeCondition("deleted_at", TYPES.timestamp, $condition, val);
      },
      deletionReason($condition, val) {
        return applyAttributeCondition("deletion_reason", TYPES.text, $condition, val);
      },
      organizationId: AttachmentCondition_organizationIdApply,
      rowId: EmojiCondition_rowIdApply,
      subscriptionId($condition, val) {
        return applyAttributeCondition("subscription_id", TYPES.text, $condition, val);
      },
      updatedAt: AssigneeCondition_updatedAtApply,
      viewMode: UserPreferenceCondition_viewModeApply
    }
  },
  SettingFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      billingAccountId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("billingAccountId", "billing_account_id", spec_settings.attributes.billing_account_id, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_settings.attributes.created_at, queryBuilder, value);
      },
      deletedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("deletedAt", "deleted_at", spec_settings.attributes.deleted_at, queryBuilder, value);
      },
      deletionReason(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("deletionReason", "deletion_reason", spec_settings.attributes.deletion_reason, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      organizationId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("organizationId", "organization_id", spec_settings.attributes.organization_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_settings.attributes.id, queryBuilder, value);
      },
      subscriptionId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("subscriptionId", "subscription_id", spec_settings.attributes.subscription_id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_settings.attributes.updated_at, queryBuilder, value);
      },
      viewMode(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("viewMode", "view_mode", spec_settings.attributes.view_mode, queryBuilder, value);
      }
    }
  },
  SettingHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  SettingHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_settings.attributes.created_at, "created_at", $having);
      },
      deletedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_settings.attributes.deleted_at, "deleted_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_settings.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  SettingPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      updatedAt: AssigneeInput_updatedAtApply,
      viewMode: UserPreferenceInput_viewModeApply
    }
  },
  StringFilter: {
    plans: {
      distinctFrom: pgAggregatesApply_distinctFrom,
      distinctFromInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("distinctFromInsensitive", resolveDistinct, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      endsWith($where, value) {
        return pgConnectionFilterApplyFromOperator("endsWith", resolveLike, resolveInputEndsWith, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      endsWithInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("endsWithInsensitive", resolveILike, resolveInputEndsWith, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      equalTo: pgAggregatesApply_equalTo,
      equalToInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("equalToInsensitive", resolveEquality, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("greaterThanInsensitive", resolveGreaterThan, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      greaterThanOrEqualToInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("greaterThanOrEqualToInsensitive", resolveGreaterThanOrEqualTo, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      in: pgAggregatesApply_in,
      includes($where, value) {
        return pgConnectionFilterApplyFromOperator("includes", resolveLike, resolveInputContains, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      includesInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("includesInsensitive", resolveILike, resolveInputContains, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      inInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("inInsensitive", resolveEqualsAny, undefined, resolveInputCodecInsensitiveOperator_list, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator_list, $where, value);
      },
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("lessThanInsensitive", resolveLessThan, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      lessThanOrEqualToInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("lessThanOrEqualToInsensitive", resolveLessThanOrEqualTo, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      like($where, value) {
        return pgConnectionFilterApplyFromOperator("like", resolveLike, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      likeInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("likeInsensitive", resolveILike, undefined, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notDistinctFromInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notDistinctFromInsensitive", resolveNotDistinct, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      notEndsWith($where, value) {
        return pgConnectionFilterApplyFromOperator("notEndsWith", resolveNotLike, resolveInputEndsWith, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      notEndsWithInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notEndsWithInsensitive", resolveNotILike, resolveInputEndsWith, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      notEqualTo: pgAggregatesApply_notEqualTo,
      notEqualToInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notEqualToInsensitive", resolveInequality, undefined, resolveInputCodecInsensitiveOperator, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator, $where, value);
      },
      notIn: pgAggregatesApply_notIn,
      notIncludes($where, value) {
        return pgConnectionFilterApplyFromOperator("notIncludes", resolveNotLike, resolveInputContains, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      notIncludesInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notIncludesInsensitive", resolveNotILike, resolveInputContains, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      notInInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notInInsensitive", resolveInequalAll, undefined, resolveInputCodecInsensitiveOperator_list, resolveSqlIdentifierInsensitiveOperator, resolveSqlValueInsensitiveOperator_list, $where, value);
      },
      notLike($where, value) {
        return pgConnectionFilterApplyFromOperator("notLike", resolveNotLike, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      notLikeInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notLikeInsensitive", resolveNotILike, undefined, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      notStartsWith($where, value) {
        return pgConnectionFilterApplyFromOperator("notStartsWith", resolveNotLike, resolveInputStartsWith, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      notStartsWithInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("notStartsWithInsensitive", resolveNotILike, resolveInputStartsWith, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      },
      startsWith($where, value) {
        return pgConnectionFilterApplyFromOperator("startsWith", resolveLike, resolveInputStartsWith, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      startsWithInsensitive($where, value) {
        return pgConnectionFilterApplyFromOperator("startsWithInsensitive", resolveILike, resolveInputStartsWith, resolveInputCodecInsensitive, resolveSqlIdentifierInsensitive, undefined, $where, value);
      }
    }
  },
  StringListFilter: {
    plans: {
      anyEqualTo($where, value) {
        return pgConnectionFilterApplyFromOperator("anyEqualTo", resolveAnyEqualTo, undefined, resolveArrayItemInputCodecSensitive, undefined, undefined, $where, value);
      },
      anyGreaterThan($where, value) {
        return pgConnectionFilterApplyFromOperator("anyGreaterThan", resolveAnyGreaterThan, undefined, resolveArrayItemInputCodecSensitive, undefined, undefined, $where, value);
      },
      anyGreaterThanOrEqualTo($where, value) {
        return pgConnectionFilterApplyFromOperator("anyGreaterThanOrEqualTo", resolveAnyGreaterThanOrEqualTo, undefined, resolveArrayItemInputCodecSensitive, undefined, undefined, $where, value);
      },
      anyLessThan($where, value) {
        return pgConnectionFilterApplyFromOperator("anyLessThan", resolveAnyLessThan, undefined, resolveArrayItemInputCodecSensitive, undefined, undefined, $where, value);
      },
      anyLessThanOrEqualTo($where, value) {
        return pgConnectionFilterApplyFromOperator("anyLessThanOrEqualTo", resolveAnyLessThanOrEqualTo, undefined, resolveArrayItemInputCodecSensitive, undefined, undefined, $where, value);
      },
      anyNotEqualTo($where, value) {
        return pgConnectionFilterApplyFromOperator("anyNotEqualTo", resolveAnyNotEqualTo, undefined, resolveArrayItemInputCodecSensitive, undefined, undefined, $where, value);
      },
      containedBy($where, value) {
        return pgConnectionFilterApplyFromOperator("containedBy", resolveContainedBy, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      contains($where, value) {
        return pgConnectionFilterApplyFromOperator("contains", resolveContains, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      },
      distinctFrom: pgAggregatesApply_distinctFrom,
      equalTo: pgAggregatesApply_equalTo,
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notEqualTo: pgAggregatesApply_notEqualTo,
      overlaps($where, value) {
        return pgConnectionFilterApplyFromOperator("overlaps", resolveOverlaps, undefined, resolveInputCodecSensitive, resolveSqlIdentifierSensitive, undefined, $where, value);
      }
    }
  },
  TaskCondition: {
    plans: {
      authorId: AttachmentCondition_authorIdApply,
      columnId($condition, val) {
        return applyAttributeCondition("column_id", TYPES.uuid, $condition, val);
      },
      columnIndex: TaskCondition_columnIndexApply,
      content($condition, val) {
        return applyAttributeCondition("content", TYPES.text, $condition, val);
      },
      createdAt: AssigneeCondition_createdAtApply,
      description: PostCondition_descriptionApply,
      dueDate($condition, val) {
        return applyAttributeCondition("due_date", TYPES.timestamptz, $condition, val);
      },
      dueHasTime($condition, val) {
        return applyAttributeCondition("due_has_time", TYPES.boolean, $condition, val);
      },
      number($condition, val) {
        return applyAttributeCondition("number", TYPES.int, $condition, val);
      },
      priority($condition, val) {
        return applyAttributeCondition("priority", TYPES.varchar, $condition, val);
      },
      project(condition, nodeId) {
        return pgConditionApplyNodeId(getIdentifiers_project, localAttributeCodecs_task_projectByMyProjectId, registryConfig.pgRelations.task.projectByMyProjectId.localAttributes, "Project", condition, nodeId);
      },
      projectId: TaskCondition_projectIdApply,
      rowId: EmojiCondition_rowIdApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  TaskFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      assignees($where, value) {
        assertAllowed(value, "object");
        const $rel = $where.andPlan();
        $rel.extensions.pgFilterRelation = {
          tableExpression: assigneeIdentifier,
          alias: spec_resource_assigneePgResource.name,
          localAttributes: registryConfig.pgRelations.task.assigneesByTheirTaskId.localAttributes,
          remoteAttributes: registryConfig.pgRelations.task.assigneesByTheirTaskId.remoteAttributes
        };
        return $rel;
      },
      assigneesExist($where, value) {
        assertAllowed(value, "scalar");
        if (value == null) return;
        const $subQuery = $where.existsPlan({
          tableExpression: assigneeIdentifier,
          alias: spec_resource_assigneePgResource.name,
          equals: value
        });
        registryConfig.pgRelations.task.assigneesByTheirTaskId.localAttributes.forEach((localAttribute, i) => {
          const remoteAttribute = registryConfig.pgRelations.task.assigneesByTheirTaskId.remoteAttributes[i];
          $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
        });
      },
      authorId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("authorId", "author_id", spec_task.attributes.author_id, queryBuilder, value);
      },
      columnId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("columnId", "column_id", spec_task.attributes.column_id, queryBuilder, value);
      },
      columnIndex(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("columnIndex", "column_index", spec_task.attributes.column_index, queryBuilder, value);
      },
      content(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("content", "content", spec_task.attributes.content, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_task.attributes.created_at, queryBuilder, value);
      },
      description(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("description", "description", spec_task.attributes.description, queryBuilder, value);
      },
      dueDate(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("dueDate", "due_date", spec_task.attributes.due_date, queryBuilder, value);
      },
      dueHasTime(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("dueHasTime", "due_has_time", spec_task.attributes.due_has_time, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      number(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("number", "number", spec_task.attributes.number, queryBuilder, value);
      },
      or: AssigneeFilter_orApply,
      priority(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("priority", "priority", spec_task.attributes.priority, queryBuilder, value);
      },
      project($where, value) {
        return pgConnectionFilterApplySingleRelation(spec_resource_projectPgResource, projectIdentifier, registryConfig.pgRelations.task.projectByMyProjectId.localAttributes, registryConfig.pgRelations.task.projectByMyProjectId.remoteAttributes, $where, value);
      },
      projectId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectId", "project_id", spec_task.attributes.project_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_task.attributes.id, queryBuilder, value);
      },
      taskLabels($where, value) {
        assertAllowed(value, "object");
        const $rel = $where.andPlan();
        $rel.extensions.pgFilterRelation = {
          tableExpression: taskLabelIdentifier,
          alias: spec_resource_task_labelPgResource.name,
          localAttributes: registryConfig.pgRelations.task.taskLabelsByTheirTaskId.localAttributes,
          remoteAttributes: registryConfig.pgRelations.task.taskLabelsByTheirTaskId.remoteAttributes
        };
        return $rel;
      },
      taskLabelsExist($where, value) {
        assertAllowed(value, "scalar");
        if (value == null) return;
        const $subQuery = $where.existsPlan({
          tableExpression: taskLabelIdentifier,
          alias: spec_resource_task_labelPgResource.name,
          equals: value
        });
        registryConfig.pgRelations.task.taskLabelsByTheirTaskId.localAttributes.forEach((localAttribute, i) => {
          const remoteAttribute = registryConfig.pgRelations.task.taskLabelsByTheirTaskId.remoteAttributes[i];
          $subQuery.where(sql`${$where.alias}.${sql.identifier(localAttribute)} = ${$subQuery.alias}.${sql.identifier(remoteAttribute)}`);
        });
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_task.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  TaskHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  TaskHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_task.attributes.created_at, "created_at", $having);
      },
      dueDate($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_task.attributes.due_date, "due_date", $having);
      },
      number($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_task.attributes.number, "number", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_task.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      authorId: PostInput_authorIdApply,
      columnId: TaskInput_columnIdApply,
      columnIndex: ProjectInput_columnIndexApply,
      content: TaskInput_contentApply,
      createdAt: AssigneeInput_createdAtApply,
      description: PostInput_descriptionApply,
      dueDate: TaskInput_dueDateApply,
      dueHasTime: TaskInput_dueHasTimeApply,
      priority: TaskInput_priorityApply,
      projectId: ColumnInput_projectIdApply,
      rowId: ColumnInput_rowIdApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  TaskLabelAggregatesFilter: {
    plans: {
      distinctCount: AssigneeAggregatesFilter_distinctCountApply,
      filter: filterApply
    }
  },
  TaskLabelCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      labelId($condition, val) {
        return applyAttributeCondition("label_id", TYPES.uuid, $condition, val);
      },
      taskId: AssigneeCondition_taskIdApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  TaskLabelDistinctCountAggregateFilter: {
    plans: {
      createdAt: AssigneeDistinctCountAggregateFilter_createdAtApply,
      labelId($parent, input) {
        return pgAggregateApplyAttributeOrder("label_id", TYPES.bigint, TYPES.uuid, $parent, input);
      },
      taskId: AssigneeDistinctCountAggregateFilter_taskIdApply,
      updatedAt: AssigneeDistinctCountAggregateFilter_updatedAtApply
    }
  },
  TaskLabelFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_taskLabel.attributes.created_at, queryBuilder, value);
      },
      labelId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("labelId", "label_id", spec_taskLabel.attributes.label_id, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      taskId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("taskId", "task_id", spec_taskLabel.attributes.task_id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_taskLabel.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  TaskLabelHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  TaskLabelHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_taskLabel.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_taskLabel.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  TaskLabelInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      labelId(obj, val, info) {
        obj.set("label_id", bakedInputRuntime(info.schema, info.field.type, val));
      },
      taskId: AssigneeInput_taskIdApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  TaskPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      columnId: TaskInput_columnIdApply,
      columnIndex: ProjectInput_columnIndexApply,
      content: TaskInput_contentApply,
      createdAt: AssigneeInput_createdAtApply,
      description: PostInput_descriptionApply,
      dueDate: TaskInput_dueDateApply,
      dueHasTime: TaskInput_dueHasTimeApply,
      priority: TaskInput_priorityApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  TaskToManyAssigneeFilter: {
    plans: {
      aggregates: TaskToManyAssigneeFilter_aggregatesApply,
      every: TaskToManyAssigneeFilter_everyApply,
      none: TaskToManyAssigneeFilter_noneApply,
      some: TaskToManyAssigneeFilter_someApply
    }
  },
  TaskToManyTaskLabelFilter: {
    plans: {
      aggregates: TaskToManyAssigneeFilter_aggregatesApply,
      every: TaskToManyAssigneeFilter_everyApply,
      none: TaskToManyAssigneeFilter_noneApply,
      some: TaskToManyAssigneeFilter_someApply
    }
  },
  UpdateColumnInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateEmojiInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateLabelInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateNotificationPreferenceInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdatePostInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateProjectColumnInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateProjectInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateProjectLinkInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateSettingInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateTaskInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateUserInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UpdateUserPreferenceInput: {
    plans: {
      clientMutationId: applyClientMutationIdForCreate,
      patch: applyCreateFields
    }
  },
  UserCondition: {
    plans: {
      avatarUrl($condition, val) {
        return applyAttributeCondition("avatar_url", TYPES.text, $condition, val);
      },
      createdAt: AssigneeCondition_createdAtApply,
      identityProviderId($condition, val) {
        return applyAttributeCondition("identity_provider_id", TYPES.uuid, $condition, val);
      },
      name: ProjectCondition_nameApply,
      rowId: EmojiCondition_rowIdApply,
      updatedAt: AssigneeCondition_updatedAtApply
    }
  },
  UserFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      avatarUrl(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("avatarUrl", "avatar_url", spec_user.attributes.avatar_url, queryBuilder, value);
      },
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_user.attributes.created_at, queryBuilder, value);
      },
      identityProviderId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("identityProviderId", "identity_provider_id", spec_user.attributes.identity_provider_id, queryBuilder, value);
      },
      name(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("name", "name", spec_user.attributes.name, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_user.attributes.id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_user.attributes.updated_at, queryBuilder, value);
      }
    }
  },
  UserHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  UserHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_user.attributes.created_at, "created_at", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_user.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      avatarUrl: UserInput_avatarUrlApply,
      createdAt: AssigneeInput_createdAtApply,
      identityProviderId(obj, val, info) {
        obj.set("identity_provider_id", bakedInputRuntime(info.schema, info.field.type, val));
      },
      name: LabelInput_nameApply,
      rowId: ColumnInput_rowIdApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  UserPatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      avatarUrl: UserInput_avatarUrlApply,
      createdAt: AssigneeInput_createdAtApply,
      name: LabelInput_nameApply,
      updatedAt: AssigneeInput_updatedAtApply
    }
  },
  UserPreferenceCondition: {
    plans: {
      createdAt: AssigneeCondition_createdAtApply,
      pinOrder($condition, val) {
        return applyAttributeCondition("pin_order", TYPES.int, $condition, val);
      },
      projectId: TaskCondition_projectIdApply,
      rowId: EmojiCondition_rowIdApply,
      updatedAt: AssigneeCondition_updatedAtApply,
      userId: AssigneeCondition_userIdApply,
      viewMode: UserPreferenceCondition_viewModeApply
    }
  },
  UserPreferenceFilter: {
    plans: {
      and: AssigneeFilter_andApply,
      createdAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("createdAt", "created_at", spec_userPreference.attributes.created_at, queryBuilder, value);
      },
      hiddenColumnIds(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("hiddenColumnIds", "hidden_column_ids", spec_userPreference.attributes.hidden_column_ids, queryBuilder, value);
      },
      not: AssigneeFilter_notApply,
      or: AssigneeFilter_orApply,
      pinOrder(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("pinOrder", "pin_order", spec_userPreference.attributes.pin_order, queryBuilder, value);
      },
      projectId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("projectId", "project_id", spec_userPreference.attributes.project_id, queryBuilder, value);
      },
      rowId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("rowId", "id", spec_userPreference.attributes.id, queryBuilder, value);
      },
      updatedAt(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("updatedAt", "updated_at", spec_userPreference.attributes.updated_at, queryBuilder, value);
      },
      userId(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("userId", "user_id", spec_userPreference.attributes.user_id, queryBuilder, value);
      },
      viewMode(queryBuilder, value) {
        return pgConnectionFilterApplyAttribute("viewMode", "view_mode", spec_userPreference.attributes.view_mode, queryBuilder, value);
      }
    }
  },
  UserPreferenceHavingAverageInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_average, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingDistinctCountInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_distinctCount, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingInput: {
    plans: {
      AND: pgAggregatesApplyAnd,
      average: pgAggregatesPlanAggregatesField,
      distinctCount: pgAggregatesPlanAggregatesField,
      max: pgAggregatesPlanAggregatesField,
      min: pgAggregatesPlanAggregatesField,
      OR: AssigneeHavingInput_ORApply,
      stddevPopulation: pgAggregatesPlanAggregatesField,
      stddevSample: pgAggregatesPlanAggregatesField,
      sum: pgAggregatesPlanAggregatesField,
      variancePopulation: pgAggregatesPlanAggregatesField,
      varianceSample: pgAggregatesPlanAggregatesField
    }
  },
  UserPreferenceHavingMaxInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_max, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingMinInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_min, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingStddevPopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevPopulation, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingStddevSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_stddevSample, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingSumInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_sum, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingVariancePopulationInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_variancePopulation, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceHavingVarianceSampleInput: {
    plans: {
      createdAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_userPreference.attributes.created_at, "created_at", $having);
      },
      pinOrder($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_userPreference.attributes.pin_order, "pin_order", $having);
      },
      updatedAt($having) {
        return pgAggregatesApplyAttributeFilter(pgAggregateSpec_varianceSample, spec_userPreference.attributes.updated_at, "updated_at", $having);
      }
    }
  },
  UserPreferenceInput: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      hiddenColumnIds: UserPreferenceInput_hiddenColumnIdsApply,
      pinOrder: UserPreferenceInput_pinOrderApply,
      projectId: ColumnInput_projectIdApply,
      rowId: ColumnInput_rowIdApply,
      updatedAt: AssigneeInput_updatedAtApply,
      userId: AssigneeInput_userIdApply,
      viewMode: UserPreferenceInput_viewModeApply
    }
  },
  UserPreferencePatch: {
    baked: createObjectAndApplyChildren,
    plans: {
      createdAt: AssigneeInput_createdAtApply,
      hiddenColumnIds: UserPreferenceInput_hiddenColumnIdsApply,
      pinOrder: UserPreferenceInput_pinOrderApply,
      updatedAt: AssigneeInput_updatedAtApply,
      viewMode: UserPreferenceInput_viewModeApply
    }
  },
  UUIDFilter: {
    plans: {
      distinctFrom: pgAggregatesApply_distinctFrom,
      equalTo: pgAggregatesApply_equalTo,
      greaterThan: pgAggregatesApply_greaterThan,
      greaterThanOrEqualTo: pgAggregatesApply_greaterThanOrEqualTo,
      in: pgAggregatesApply_in,
      isNull: pgAggregatesApply_isNull,
      lessThan: pgAggregatesApply_lessThan,
      lessThanOrEqualTo: pgAggregatesApply_lessThanOrEqualTo,
      notDistinctFrom: pgAggregatesApply_notDistinctFrom,
      notEqualTo: pgAggregatesApply_notEqualTo,
      notIn: pgAggregatesApply_notIn
    }
  }
};
export const scalars = {
  BigFloat: {
    serialize: toString,
    parseValue: toString,
    parseLiteral(ast) {
      if (ast.kind === Kind.STRING) return ast.value;
      throw new GraphQLError(`BigFloat can only parse string values (kind='${ast.kind}')`);
    }
  },
  BigInt: {
    serialize: toString,
    parseValue: toString,
    parseLiteral(ast) {
      if (ast.kind === Kind.STRING) return ast.value;
      throw new GraphQLError(`BigInt can only parse string values (kind='${ast.kind}')`);
    }
  },
  Cursor: {
    serialize: toString,
    parseValue: toString,
    parseLiteral(ast) {
      if (ast.kind === Kind.STRING) return ast.value;
      throw new GraphQLError(`Cursor can only parse string values (kind='${ast.kind}')`);
    }
  },
  Datetime: {
    serialize: toString,
    parseValue: toString,
    parseLiteral(ast) {
      if (ast.kind === Kind.STRING) return ast.value;
      throw new GraphQLError(`Datetime can only parse string values (kind='${ast.kind}')`);
    }
  },
  JSON: {
    serialize: JSONSerialize,
    parseValue: JSONSerialize,
    parseLiteral: (() => {
      const parseLiteralToObject = (ast, variables) => {
        switch (ast.kind) {
          case Kind.STRING:
          case Kind.BOOLEAN:
            return ast.value;
          case Kind.INT:
          case Kind.FLOAT:
            return parseFloat(ast.value);
          case Kind.OBJECT:
            {
              const value = Object.create(null);
              ast.fields.forEach(field => {
                value[field.name.value] = parseLiteralToObject(field.value, variables);
              });
              return value;
            }
          case Kind.LIST:
            return ast.values.map(n => parseLiteralToObject(n, variables));
          case Kind.NULL:
            return null;
          case Kind.VARIABLE:
            {
              const name = ast.name.value;
              return variables ? variables[name] : void 0;
            }
          default:
            return;
        }
      };
      return parseLiteralToObject;
    })()
  },
  UUID: {
    serialize: toString,
    parseValue(value) {
      return coerce("" + value);
    },
    parseLiteral(ast) {
      if (ast.kind === Kind.STRING) return coerce(ast.value);
      throw new GraphQLError(`UUID can only parse string values (kind = '${ast.kind}')`);
    }
  }
};
export const enums = {
  AssigneeGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      DELETED_AT($pgSelect) {
        applyGroupByAttribute("deleted_at", TYPES.timestamptz, $pgSelect);
      },
      DELETED_AT_TRUNCATED_TO_DAY(qb) {
        applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_day, "deleted_at", TYPES.timestamptz, qb);
      },
      DELETED_AT_TRUNCATED_TO_HOUR(qb) {
        applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_hour, "deleted_at", TYPES.timestamptz, qb);
      },
      TASK_ID: AssigneeGroupBy_TASK_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply,
      USER_ID: AssigneeGroupBy_USER_IDApply
    }
  },
  AssigneeOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      DELETED_AT_ASC: AssigneeOrderBy_DELETED_AT_ASCApply,
      DELETED_AT_DESC: AssigneeOrderBy_DELETED_AT_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        assigneeUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        assigneeUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      TASK_ID_ASC: AssigneeOrderBy_TASK_ID_ASCApply,
      TASK_ID_DESC: AssigneeOrderBy_TASK_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      USER_ID_ASC: AssigneeOrderBy_USER_ID_ASCApply,
      USER_ID_DESC: AssigneeOrderBy_USER_ID_DESCApply
    }
  },
  AttachmentGroupBy: {
    values: {
      AUTHOR_ID: AttachmentGroupBy_AUTHOR_IDApply,
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      FILE_SIZE($pgSelect) {
        applyGroupByAttribute("file_size", TYPES.int, $pgSelect);
      },
      FILENAME($pgSelect) {
        applyGroupByAttribute("filename", TYPES.text, $pgSelect);
      },
      HEIGHT($pgSelect) {
        applyGroupByAttribute("height", TYPES.int, $pgSelect);
      },
      KIND($pgSelect) {
        applyGroupByAttribute("kind", TYPES.text, $pgSelect);
      },
      METADATA($pgSelect) {
        applyGroupByAttribute("metadata", TYPES.jsonb, $pgSelect);
      },
      MIME_TYPE($pgSelect) {
        applyGroupByAttribute("mime_type", TYPES.text, $pgSelect);
      },
      ORGANIZATION_ID: AttachmentGroupBy_ORGANIZATION_IDApply,
      POST_ID: EmojiGroupBy_POST_IDApply,
      STORAGE_KEY($pgSelect) {
        applyGroupByAttribute("storage_key", TYPES.text, $pgSelect);
      },
      TASK_ID: AssigneeGroupBy_TASK_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply,
      URL: AttachmentGroupBy_URLApply,
      WIDTH($pgSelect) {
        applyGroupByAttribute("width", TYPES.int, $pgSelect);
      }
    }
  },
  AttachmentOrderBy: {
    values: {
      AUTHOR_ID_ASC: AttachmentOrderBy_AUTHOR_ID_ASCApply,
      AUTHOR_ID_DESC: AttachmentOrderBy_AUTHOR_ID_DESCApply,
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      FILE_SIZE_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "file_size",
          direction: "ASC"
        });
      },
      FILE_SIZE_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "file_size",
          direction: "DESC"
        });
      },
      FILENAME_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "filename",
          direction: "ASC"
        });
      },
      FILENAME_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "filename",
          direction: "DESC"
        });
      },
      HEIGHT_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "height",
          direction: "ASC"
        });
      },
      HEIGHT_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "height",
          direction: "DESC"
        });
      },
      KIND_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "kind",
          direction: "ASC"
        });
      },
      KIND_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "kind",
          direction: "DESC"
        });
      },
      MIME_TYPE_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "mime_type",
          direction: "ASC"
        });
      },
      MIME_TYPE_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "mime_type",
          direction: "DESC"
        });
      },
      ORGANIZATION_ID_ASC: AttachmentOrderBy_ORGANIZATION_ID_ASCApply,
      ORGANIZATION_ID_DESC: AttachmentOrderBy_ORGANIZATION_ID_DESCApply,
      POST_ID_ASC: EmojiOrderBy_POST_ID_ASCApply,
      POST_ID_DESC: EmojiOrderBy_POST_ID_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        attachmentUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        attachmentUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      STORAGE_KEY_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "storage_key",
          direction: "ASC"
        });
      },
      STORAGE_KEY_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "storage_key",
          direction: "DESC"
        });
      },
      TASK_ID_ASC: AttachmentOrderBy_TASK_ID_ASCApply,
      TASK_ID_DESC: AttachmentOrderBy_TASK_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      URL_ASC: AttachmentOrderBy_URL_ASCApply,
      URL_DESC: AttachmentOrderBy_URL_DESCApply,
      WIDTH_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "width",
          direction: "ASC"
        });
      },
      WIDTH_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "width",
          direction: "DESC"
        });
      }
    }
  },
  ColumnGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      ICON: ColumnGroupBy_ICONApply,
      INDEX: ColumnGroupBy_INDEXApply,
      IS_DONE($pgSelect) {
        applyGroupByAttribute("is_done", TYPES.boolean, $pgSelect);
      },
      PROJECT_ID: TaskGroupBy_PROJECT_IDApply,
      TITLE: PostGroupBy_TITLEApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  ColumnOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      ICON_ASC: ColumnOrderBy_ICON_ASCApply,
      ICON_DESC: ColumnOrderBy_ICON_DESCApply,
      INDEX_ASC: ColumnOrderBy_INDEX_ASCApply,
      INDEX_DESC: ColumnOrderBy_INDEX_DESCApply,
      IS_DONE_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "is_done",
          direction: "ASC"
        });
      },
      IS_DONE_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "is_done",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        columnUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        columnUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PROJECT_ID_ASC: ColumnOrderBy_PROJECT_ID_ASCApply,
      PROJECT_ID_DESC: ColumnOrderBy_PROJECT_ID_DESCApply,
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      TITLE_ASC: PostOrderBy_TITLE_ASCApply,
      TITLE_DESC: PostOrderBy_TITLE_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  EmojiGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      EMOJI($pgSelect) {
        applyGroupByAttribute("emoji", TYPES.text, $pgSelect);
      },
      POST_ID: EmojiGroupBy_POST_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply,
      USER_ID: AssigneeGroupBy_USER_IDApply
    }
  },
  EmojiOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      EMOJI_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "emoji",
          direction: "ASC"
        });
      },
      EMOJI_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "emoji",
          direction: "DESC"
        });
      },
      POST_ID_ASC: EmojiOrderBy_POST_ID_ASCApply,
      POST_ID_DESC: EmojiOrderBy_POST_ID_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        emojiUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        emojiUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      USER_ID_ASC: AssigneeOrderBy_USER_ID_ASCApply,
      USER_ID_DESC: AssigneeOrderBy_USER_ID_DESCApply
    }
  },
  LabelGroupBy: {
    values: {
      COLOR: LabelGroupBy_COLORApply,
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      ICON: ColumnGroupBy_ICONApply,
      NAME: ProjectGroupBy_NAMEApply,
      ORGANIZATION_ID: AttachmentGroupBy_ORGANIZATION_IDApply,
      PROJECT_ID: TaskGroupBy_PROJECT_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  LabelOrderBy: {
    values: {
      COLOR_ASC: ProjectOrderBy_COLOR_ASCApply,
      COLOR_DESC: ProjectOrderBy_COLOR_DESCApply,
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      ICON_ASC: ColumnOrderBy_ICON_ASCApply,
      ICON_DESC: ColumnOrderBy_ICON_DESCApply,
      NAME_ASC: ProjectOrderBy_NAME_ASCApply,
      NAME_DESC: ProjectOrderBy_NAME_DESCApply,
      ORGANIZATION_ID_ASC: AttachmentOrderBy_ORGANIZATION_ID_ASCApply,
      ORGANIZATION_ID_DESC: AttachmentOrderBy_ORGANIZATION_ID_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PROJECT_ID_ASC: ColumnOrderBy_PROJECT_ID_ASCApply,
      PROJECT_ID_DESC: ColumnOrderBy_PROJECT_ID_DESCApply,
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  NotificationPreferenceGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      EMAIL_TASK_ASSIGNED($pgSelect) {
        applyGroupByAttribute("email_task_assigned", TYPES.boolean, $pgSelect);
      },
      EMAIL_TASK_COMMENT($pgSelect) {
        applyGroupByAttribute("email_task_comment", TYPES.boolean, $pgSelect);
      },
      EMAIL_TASK_MENTION($pgSelect) {
        applyGroupByAttribute("email_task_mention", TYPES.boolean, $pgSelect);
      },
      EMAIL_TASK_MOVED($pgSelect) {
        applyGroupByAttribute("email_task_moved", TYPES.boolean, $pgSelect);
      },
      TASK_ASSIGNED_CADENCE($pgSelect) {
        applyGroupByAttribute("task_assigned_cadence", TYPES.text, $pgSelect);
      },
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  NotificationPreferenceOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      EMAIL_TASK_ASSIGNED_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_assigned",
          direction: "ASC"
        });
      },
      EMAIL_TASK_ASSIGNED_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_assigned",
          direction: "DESC"
        });
      },
      EMAIL_TASK_COMMENT_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_comment",
          direction: "ASC"
        });
      },
      EMAIL_TASK_COMMENT_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_comment",
          direction: "DESC"
        });
      },
      EMAIL_TASK_MENTION_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_mention",
          direction: "ASC"
        });
      },
      EMAIL_TASK_MENTION_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_mention",
          direction: "DESC"
        });
      },
      EMAIL_TASK_MOVED_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_moved",
          direction: "ASC"
        });
      },
      EMAIL_TASK_MOVED_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "email_task_moved",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        notification_preferenceUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        notification_preferenceUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      TASK_ASSIGNED_CADENCE_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "task_assigned_cadence",
          direction: "ASC"
        });
      },
      TASK_ASSIGNED_CADENCE_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "task_assigned_cadence",
          direction: "DESC"
        });
      },
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      USER_ID_ASC: UserPreferenceOrderBy_USER_ID_ASCApply,
      USER_ID_DESC: UserPreferenceOrderBy_USER_ID_DESCApply
    }
  },
  PostGroupBy: {
    values: {
      AUTHOR_ID: AttachmentGroupBy_AUTHOR_IDApply,
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      DESCRIPTION: PostGroupBy_DESCRIPTIONApply,
      TASK_ID: AssigneeGroupBy_TASK_IDApply,
      TITLE: PostGroupBy_TITLEApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  PostOrderBy: {
    values: {
      AUTHOR_ID_ASC: AttachmentOrderBy_AUTHOR_ID_ASCApply,
      AUTHOR_ID_DESC: AttachmentOrderBy_AUTHOR_ID_DESCApply,
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      DESCRIPTION_ASC: PostOrderBy_DESCRIPTION_ASCApply,
      DESCRIPTION_DESC: PostOrderBy_DESCRIPTION_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        postUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        postUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      TASK_ID_ASC: AttachmentOrderBy_TASK_ID_ASCApply,
      TASK_ID_DESC: AttachmentOrderBy_TASK_ID_DESCApply,
      TITLE_ASC: PostOrderBy_TITLE_ASCApply,
      TITLE_DESC: PostOrderBy_TITLE_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  ProjectColumnGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      ICON: ColumnGroupBy_ICONApply,
      INDEX: ColumnGroupBy_INDEXApply,
      ORGANIZATION_ID: AttachmentGroupBy_ORGANIZATION_IDApply,
      TITLE: PostGroupBy_TITLEApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  ProjectColumnOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      ICON_ASC: ColumnOrderBy_ICON_ASCApply,
      ICON_DESC: ColumnOrderBy_ICON_DESCApply,
      INDEX_ASC: ColumnOrderBy_INDEX_ASCApply,
      INDEX_DESC: ColumnOrderBy_INDEX_DESCApply,
      ORGANIZATION_ID_ASC: AttachmentOrderBy_ORGANIZATION_ID_ASCApply,
      ORGANIZATION_ID_DESC: AttachmentOrderBy_ORGANIZATION_ID_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        project_columnUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        project_columnUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      TITLE_ASC: PostOrderBy_TITLE_ASCApply,
      TITLE_DESC: PostOrderBy_TITLE_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  ProjectGroupBy: {
    values: {
      BACKGROUND($pgSelect) {
        applyGroupByAttribute("background", TYPES.jsonb, $pgSelect);
      },
      COLOR($pgSelect) {
        applyGroupByAttribute("color", TYPES.varchar, $pgSelect);
      },
      COLUMN_INDEX: TaskGroupBy_COLUMN_INDEXApply,
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      DESCRIPTION: PostGroupBy_DESCRIPTIONApply,
      IMAGE($pgSelect) {
        applyGroupByAttribute("image", TYPES.text, $pgSelect);
      },
      IMAGE_LQIP($pgSelect) {
        applyGroupByAttribute("image_lqip", TYPES.text, $pgSelect);
      },
      IS_PUBLIC($pgSelect) {
        applyGroupByAttribute("is_public", TYPES.boolean, $pgSelect);
      },
      NAME: ProjectGroupBy_NAMEApply,
      NEXT_TASK_NUMBER($pgSelect) {
        applyGroupByAttribute("next_task_number", TYPES.int, $pgSelect);
      },
      ORGANIZATION_ID: AttachmentGroupBy_ORGANIZATION_IDApply,
      PREFIX($pgSelect) {
        applyGroupByAttribute("prefix", TYPES.varchar, $pgSelect);
      },
      PROJECT_COLUMN_ID($pgSelect) {
        applyGroupByAttribute("project_column_id", TYPES.uuid, $pgSelect);
      },
      SLUG($pgSelect) {
        applyGroupByAttribute("slug", TYPES.text, $pgSelect);
      },
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  ProjectLabelGroupBy: {
    values: {
      COLOR: LabelGroupBy_COLORApply,
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      ICON: ColumnGroupBy_ICONApply,
      NAME: ProjectGroupBy_NAMEApply,
      ORGANIZATION_ID: AttachmentGroupBy_ORGANIZATION_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  ProjectLabelOrderBy: {
    values: {
      COLOR_ASC: ProjectOrderBy_COLOR_ASCApply,
      COLOR_DESC: ProjectOrderBy_COLOR_DESCApply,
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      ICON_ASC: ColumnOrderBy_ICON_ASCApply,
      ICON_DESC: ColumnOrderBy_ICON_DESCApply,
      NAME_ASC: ProjectOrderBy_NAME_ASCApply,
      NAME_DESC: ProjectOrderBy_NAME_DESCApply,
      ORGANIZATION_ID_ASC: AttachmentOrderBy_ORGANIZATION_ID_ASCApply,
      ORGANIZATION_ID_DESC: AttachmentOrderBy_ORGANIZATION_ID_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        project_labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        project_labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  ProjectLinkGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      ORDER($pgSelect) {
        applyGroupByAttribute("order", TYPES.int, $pgSelect);
      },
      PROJECT_ID: TaskGroupBy_PROJECT_IDApply,
      TITLE: PostGroupBy_TITLEApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply,
      URL: AttachmentGroupBy_URLApply
    }
  },
  ProjectLinkOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      ORDER_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "order",
          direction: "ASC"
        });
      },
      ORDER_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "order",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        project_linkUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        project_linkUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PROJECT_ID_ASC: ColumnOrderBy_PROJECT_ID_ASCApply,
      PROJECT_ID_DESC: ColumnOrderBy_PROJECT_ID_DESCApply,
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      TITLE_ASC: PostOrderBy_TITLE_ASCApply,
      TITLE_DESC: PostOrderBy_TITLE_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      URL_ASC: AttachmentOrderBy_URL_ASCApply,
      URL_DESC: AttachmentOrderBy_URL_DESCApply
    }
  },
  ProjectOrderBy: {
    values: {
      COLOR_ASC: ProjectOrderBy_COLOR_ASCApply,
      COLOR_DESC: ProjectOrderBy_COLOR_DESCApply,
      COLUMN_INDEX_ASC: TaskOrderBy_COLUMN_INDEX_ASCApply,
      COLUMN_INDEX_DESC: TaskOrderBy_COLUMN_INDEX_DESCApply,
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      DESCRIPTION_ASC: PostOrderBy_DESCRIPTION_ASCApply,
      DESCRIPTION_DESC: PostOrderBy_DESCRIPTION_DESCApply,
      IMAGE_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "image",
          direction: "ASC"
        });
      },
      IMAGE_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "image",
          direction: "DESC"
        });
      },
      IMAGE_LQIP_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "image_lqip",
          direction: "ASC"
        });
      },
      IMAGE_LQIP_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "image_lqip",
          direction: "DESC"
        });
      },
      IS_PUBLIC_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "is_public",
          direction: "ASC"
        });
      },
      IS_PUBLIC_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "is_public",
          direction: "DESC"
        });
      },
      NAME_ASC: ProjectOrderBy_NAME_ASCApply,
      NAME_DESC: ProjectOrderBy_NAME_DESCApply,
      NEXT_TASK_NUMBER_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "next_task_number",
          direction: "ASC"
        });
      },
      NEXT_TASK_NUMBER_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "next_task_number",
          direction: "DESC"
        });
      },
      ORGANIZATION_ID_ASC: AttachmentOrderBy_ORGANIZATION_ID_ASCApply,
      ORGANIZATION_ID_DESC: AttachmentOrderBy_ORGANIZATION_ID_DESCApply,
      PREFIX_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "prefix",
          direction: "ASC"
        });
      },
      PREFIX_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "prefix",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        projectUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        projectUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PROJECT_COLUMN_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "project_column_id",
          direction: "ASC"
        });
      },
      PROJECT_COLUMN_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "project_column_id",
          direction: "DESC"
        });
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      SLUG_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "slug",
          direction: "ASC"
        });
        queryBuilder.setOrderIsUnique();
      },
      SLUG_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "slug",
          direction: "DESC"
        });
        queryBuilder.setOrderIsUnique();
      },
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  ProjectProjectLabelGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      PROJECT_ID: TaskGroupBy_PROJECT_IDApply,
      PROJECT_LABEL_ID($pgSelect) {
        applyGroupByAttribute("project_label_id", TYPES.uuid, $pgSelect);
      }
    }
  },
  ProjectProjectLabelOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        project_project_labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        project_project_labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PROJECT_ID_ASC: TaskOrderBy_PROJECT_ID_ASCApply,
      PROJECT_ID_DESC: TaskOrderBy_PROJECT_ID_DESCApply,
      PROJECT_LABEL_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "project_label_id",
          direction: "ASC"
        });
      },
      PROJECT_LABEL_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "project_label_id",
          direction: "DESC"
        });
      }
    }
  },
  SettingGroupBy: {
    values: {
      BILLING_ACCOUNT_ID($pgSelect) {
        applyGroupByAttribute("billing_account_id", TYPES.text, $pgSelect);
      },
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      DELETED_AT($pgSelect) {
        applyGroupByAttribute("deleted_at", TYPES.timestamp, $pgSelect);
      },
      DELETED_AT_TRUNCATED_TO_DAY(qb) {
        applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_day, "deleted_at", TYPES.timestamp, qb);
      },
      DELETED_AT_TRUNCATED_TO_HOUR(qb) {
        applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_hour, "deleted_at", TYPES.timestamp, qb);
      },
      DELETION_REASON($pgSelect) {
        applyGroupByAttribute("deletion_reason", TYPES.text, $pgSelect);
      },
      SUBSCRIPTION_ID($pgSelect) {
        applyGroupByAttribute("subscription_id", TYPES.text, $pgSelect);
      },
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply,
      VIEW_MODE: UserPreferenceGroupBy_VIEW_MODEApply
    }
  },
  SettingOrderBy: {
    values: {
      BILLING_ACCOUNT_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "billing_account_id",
          direction: "ASC"
        });
      },
      BILLING_ACCOUNT_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "billing_account_id",
          direction: "DESC"
        });
      },
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      DELETED_AT_ASC: AssigneeOrderBy_DELETED_AT_ASCApply,
      DELETED_AT_DESC: AssigneeOrderBy_DELETED_AT_DESCApply,
      DELETION_REASON_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "deletion_reason",
          direction: "ASC"
        });
      },
      DELETION_REASON_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "deletion_reason",
          direction: "DESC"
        });
      },
      ORGANIZATION_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "organization_id",
          direction: "ASC"
        });
        queryBuilder.setOrderIsUnique();
      },
      ORGANIZATION_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "organization_id",
          direction: "DESC"
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        settingsUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        settingsUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      SUBSCRIPTION_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "subscription_id",
          direction: "ASC"
        });
      },
      SUBSCRIPTION_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "subscription_id",
          direction: "DESC"
        });
      },
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      VIEW_MODE_ASC: UserPreferenceOrderBy_VIEW_MODE_ASCApply,
      VIEW_MODE_DESC: UserPreferenceOrderBy_VIEW_MODE_DESCApply
    }
  },
  TaskGroupBy: {
    values: {
      AUTHOR_ID: AttachmentGroupBy_AUTHOR_IDApply,
      COLUMN_ID($pgSelect) {
        applyGroupByAttribute("column_id", TYPES.uuid, $pgSelect);
      },
      COLUMN_INDEX: TaskGroupBy_COLUMN_INDEXApply,
      CONTENT($pgSelect) {
        applyGroupByAttribute("content", TYPES.text, $pgSelect);
      },
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      DESCRIPTION: PostGroupBy_DESCRIPTIONApply,
      DUE_DATE($pgSelect) {
        applyGroupByAttribute("due_date", TYPES.timestamptz, $pgSelect);
      },
      DUE_DATE_TRUNCATED_TO_DAY(qb) {
        applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_day, "due_date", TYPES.timestamptz, qb);
      },
      DUE_DATE_TRUNCATED_TO_HOUR(qb) {
        applyGroupByAggregateSpec(pgAggregateGroupBySpec_truncated_to_hour, "due_date", TYPES.timestamptz, qb);
      },
      DUE_HAS_TIME($pgSelect) {
        applyGroupByAttribute("due_has_time", TYPES.boolean, $pgSelect);
      },
      NUMBER($pgSelect) {
        applyGroupByAttribute("number", TYPES.int, $pgSelect);
      },
      PRIORITY($pgSelect) {
        applyGroupByAttribute("priority", TYPES.varchar, $pgSelect);
      },
      PROJECT_ID: TaskGroupBy_PROJECT_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  TaskLabelGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      LABEL_ID($pgSelect) {
        applyGroupByAttribute("label_id", TYPES.uuid, $pgSelect);
      },
      TASK_ID: AssigneeGroupBy_TASK_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  TaskLabelOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      LABEL_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "label_id",
          direction: "ASC"
        });
      },
      LABEL_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "label_id",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        task_labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        task_labelUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      TASK_ID_ASC: AssigneeOrderBy_TASK_ID_ASCApply,
      TASK_ID_DESC: AssigneeOrderBy_TASK_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  TaskOrderBy: {
    values: {
      AUTHOR_ID_ASC: AttachmentOrderBy_AUTHOR_ID_ASCApply,
      AUTHOR_ID_DESC: AttachmentOrderBy_AUTHOR_ID_DESCApply,
      COLUMN_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "column_id",
          direction: "ASC"
        });
      },
      COLUMN_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "column_id",
          direction: "DESC"
        });
      },
      COLUMN_INDEX_ASC: TaskOrderBy_COLUMN_INDEX_ASCApply,
      COLUMN_INDEX_DESC: TaskOrderBy_COLUMN_INDEX_DESCApply,
      CONTENT_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "content",
          direction: "ASC"
        });
      },
      CONTENT_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "content",
          direction: "DESC"
        });
      },
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      DESCRIPTION_ASC: PostOrderBy_DESCRIPTION_ASCApply,
      DESCRIPTION_DESC: PostOrderBy_DESCRIPTION_DESCApply,
      DUE_DATE_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "due_date",
          direction: "ASC"
        });
      },
      DUE_DATE_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "due_date",
          direction: "DESC"
        });
      },
      DUE_HAS_TIME_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "due_has_time",
          direction: "ASC"
        });
      },
      DUE_HAS_TIME_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "due_has_time",
          direction: "DESC"
        });
      },
      NUMBER_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "number",
          direction: "ASC"
        });
      },
      NUMBER_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "number",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        taskUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        taskUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIORITY_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "priority",
          direction: "ASC"
        });
      },
      PRIORITY_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "priority",
          direction: "DESC"
        });
      },
      PROJECT_ID_ASC: TaskOrderBy_PROJECT_ID_ASCApply,
      PROJECT_ID_DESC: TaskOrderBy_PROJECT_ID_DESCApply,
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  UserGroupBy: {
    values: {
      AVATAR_URL($pgSelect) {
        applyGroupByAttribute("avatar_url", TYPES.text, $pgSelect);
      },
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      NAME: ProjectGroupBy_NAMEApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply
    }
  },
  UserOrderBy: {
    values: {
      AVATAR_URL_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "avatar_url",
          direction: "ASC"
        });
      },
      AVATAR_URL_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "avatar_url",
          direction: "DESC"
        });
      },
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      IDENTITY_PROVIDER_ID_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "identity_provider_id",
          direction: "ASC"
        });
        queryBuilder.setOrderIsUnique();
      },
      IDENTITY_PROVIDER_ID_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "identity_provider_id",
          direction: "DESC"
        });
        queryBuilder.setOrderIsUnique();
      },
      NAME_ASC: ProjectOrderBy_NAME_ASCApply,
      NAME_DESC: ProjectOrderBy_NAME_DESCApply,
      PRIMARY_KEY_ASC(queryBuilder) {
        userUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        userUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply
    }
  },
  UserPreferenceGroupBy: {
    values: {
      CREATED_AT: AssigneeGroupBy_CREATED_ATApply,
      CREATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_DAYApply,
      CREATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_CREATED_AT_TRUNCATED_TO_HOURApply,
      HIDDEN_COLUMN_IDS($pgSelect) {
        applyGroupByAttribute("hidden_column_ids", LIST_TYPES.text, $pgSelect);
      },
      PIN_ORDER($pgSelect) {
        applyGroupByAttribute("pin_order", TYPES.int, $pgSelect);
      },
      PROJECT_ID: TaskGroupBy_PROJECT_IDApply,
      UPDATED_AT: AssigneeGroupBy_UPDATED_ATApply,
      UPDATED_AT_TRUNCATED_TO_DAY: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_DAYApply,
      UPDATED_AT_TRUNCATED_TO_HOUR: AssigneeGroupBy_UPDATED_AT_TRUNCATED_TO_HOURApply,
      USER_ID: AssigneeGroupBy_USER_IDApply,
      VIEW_MODE: UserPreferenceGroupBy_VIEW_MODEApply
    }
  },
  UserPreferenceOrderBy: {
    values: {
      CREATED_AT_ASC: AssigneeOrderBy_CREATED_AT_ASCApply,
      CREATED_AT_DESC: AssigneeOrderBy_CREATED_AT_DESCApply,
      PIN_ORDER_ASC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "pin_order",
          direction: "ASC"
        });
      },
      PIN_ORDER_DESC(queryBuilder) {
        queryBuilder.orderBy({
          attribute: "pin_order",
          direction: "DESC"
        });
      },
      PRIMARY_KEY_ASC(queryBuilder) {
        user_preferenceUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "ASC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PRIMARY_KEY_DESC(queryBuilder) {
        user_preferenceUniques[0].attributes.forEach(attributeName => {
          queryBuilder.orderBy({
            attribute: attributeName,
            direction: "DESC"
          });
        });
        queryBuilder.setOrderIsUnique();
      },
      PROJECT_ID_ASC: ColumnOrderBy_PROJECT_ID_ASCApply,
      PROJECT_ID_DESC: ColumnOrderBy_PROJECT_ID_DESCApply,
      ROW_ID_ASC: EmojiOrderBy_ROW_ID_ASCApply,
      ROW_ID_DESC: EmojiOrderBy_ROW_ID_DESCApply,
      UPDATED_AT_ASC: AssigneeOrderBy_UPDATED_AT_ASCApply,
      UPDATED_AT_DESC: AssigneeOrderBy_UPDATED_AT_DESCApply,
      USER_ID_ASC: UserPreferenceOrderBy_USER_ID_ASCApply,
      USER_ID_DESC: UserPreferenceOrderBy_USER_ID_DESCApply,
      VIEW_MODE_ASC: UserPreferenceOrderBy_VIEW_MODE_ASCApply,
      VIEW_MODE_DESC: UserPreferenceOrderBy_VIEW_MODE_DESCApply
    }
  }
};
export const schema = makeGrafastSchema({
  typeDefs: typeDefs,
  objects: objects,
  interfaces: interfaces,
  inputObjects: inputObjects,
  scalars: scalars,
  enums: enums
});