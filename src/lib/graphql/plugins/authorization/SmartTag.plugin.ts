import { deletedIdentitySmartTags } from "@omnidotdev/providers/deleted-identity";
import { jsonPgSmartTags } from "postgraphile/utils";

/**
 * Smart tag plugin, which controls Postgraphile API surface emission.
 * @see https://postgraphile.org/postgraphile/5/pg-smart-tags
 */
const SmartTagPlugin = jsonPgSmartTags({
  version: 1,
  config: {
    class: {
      // API tokens store a token hash and are managed only through the
      // authorized createApiToken/revokeApiToken mutations; hide all auto-CRUD.
      api_token: {
        tags: { behavior: "-*" },
      },
      // Calendar feed tokens are a capability credential embedded in a feed URL;
      // they are managed only through the authorized createCalendarFeedToken /
      // revokeCalendarFeedToken mutations and resolved by the public feed route,
      // so hide all auto-CRUD (incl. Node) so the hash is never reachable.
      calendar_feed_token: {
        tags: { behavior: "-*" },
      },
      // Deleted accounts are recorded only by the identity webhook and read only
      // when a user would be created; never part of the public API
      ...deletedIdentitySmartTags.class,
      // Attachment writes go through REST routes (so storage + DB stay in sync),
      // so hide the auto-generated insert/update/delete mutations. Reads remain.
      attachment: {
        tags: { behavior: "-insert -update -delete" },
      },
      // Internal per-URL preview cache. Clients read it only through the custom
      // `linkPreview(url)` query, so hide all auto-generated CRUD + read surface.
      link_unfurl: {
        tags: {
          behavior: "-insert -update -delete -connection -list -single",
        },
      },
      // Webhook endpoints hold a signing secret and must be gated by workspace
      // admin; until the dedicated, authorized management mutations land they
      // are fully hidden so auto-CRUD never exposes the secret or allows an
      // ungated write. Rows are created directly by the backend for now.
      webhook_endpoint: {
        tags: {
          // `-*` removes the whole type incl. Node, so it is not reachable even
          // via the global `node(id)` field (which would otherwise leak secret)
          behavior: "-*",
        },
      },
      // Internal delivery queue; never part of the public API surface.
      webhook_delivery: {
        tags: {
          behavior: "-*",
        },
      },
      // Internal queues: the digest queue holds recipient emails and task
      // titles, the sync queue holds authorization tuples; neither is ever
      // part of the public API surface
      notification_digest_queue: {
        tags: { behavior: "-*" },
      },
      warden_sync_queue: {
        tags: { behavior: "-*" },
      },
      // Product project grants are created only through the product routes
      // (service key plus a relayed member token) and listed or revoked through
      // the authorized ProductGrant plugin; no auto-CRUD
      product_project_grant: {
        tags: { behavior: "-*" },
      },
      // Receipts of tasks a product filed with an idempotency key, written
      // and read only by the product routes; never part of the public API
      product_task_request: {
        tags: { behavior: "-*" },
      },
      // Storage accounting for project images, written only by the upload
      // routes and media cleanup; never part of the public API surface
      project_media: {
        tags: { behavior: "-*" },
      },
      // Email addresses are personal data the app never reads through GraphQL
      // (it gets the signed-in user's email from the session); keep them out of
      // the API entirely, including the userByEmail lookup
      user: {
        attribute: {
          email: { tags: { behavior: "-*" } },
          // The account's link to its sign-in, written only when the account
          // is provisioned; a writable one would let a user rebind their row
          identity_provider_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      // Tenant and parent keys are fixed once a row exists. The update checks
      // authorize the row where it is now, so a patch that rewrote one of
      // these would move the row (and, for a project, its authorization
      // tuple) into a workspace or project the caller was never checked
      // against. They stay settable on create, where the target is checked
      project: {
        attribute: {
          organization_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      column: {
        attribute: {
          project_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      project_link: {
        attribute: {
          project_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      post: {
        attribute: {
          task_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      emoji: {
        attribute: {
          post_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      label: {
        attribute: {
          project_id: { tags: { behavior: "-attribute:update" } },
          organization_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      project_column: {
        attribute: {
          organization_id: { tags: { behavior: "-attribute:update" } },
        },
      },
      // Settings are provisioned by the backend and soft-deleted by the
      // identity webhook, so only the view mode is the app's to change; the
      // workspace, billing, and deletion fields are written server-side only
      settings: {
        tags: { behavior: "-insert -delete" },
        attribute: {
          organization_id: { tags: { behavior: "-attribute:update" } },
          billing_account_id: { tags: { behavior: "-attribute:update" } },
          subscription_id: { tags: { behavior: "-attribute:update" } },
          deleted_at: { tags: { behavior: "-attribute:update" } },
          deletion_reason: { tags: { behavior: "-attribute:update" } },
        },
      },
      // Join rows are only ever created or deleted; their authorization
      // plugins check exactly those two operations
      assignee: {
        tags: { behavior: "-update" },
        // Relation filters are off (NoRelationFiltersPlugin) except where the
        // related row is visible whenever the filtered row is. An assignee is
        // visible exactly when its task is, and its user is visible to anyone
        // who can see the assignment, so the board can filter tasks by
        // assignee in both directions below
        constraint: {
          assignee_task_id_task_id_fk: {
            tags: { backwardBehavior: "+filterBy" },
          },
          assignee_user_id_user_id_fk: {
            tags: { forwardBehavior: "+filterBy" },
          },
        },
      },
      task_label: {
        tags: { behavior: "-update" },
        // A task label is visible exactly when its task is. The label it
        // points at is not (a workspace label needs membership), so filter
        // on `labelId`, never through `label`
        constraint: {
          task_label_task_id_task_id_fk: {
            tags: { backwardBehavior: "+filterBy" },
          },
        },
      },
      // A task is visible exactly when its project is. Its column is NOT
      // whitelisted: nothing in the database ties a task's column to the
      // task's project, and rows written before the move checks could point
      // at another project's column, so filter on `columnId` instead
      task: {
        constraint: {
          task_project_id_project_id_fk: {
            tags: { forwardBehavior: "+filterBy" },
          },
        },
        attribute: {
          // Assigned from the project's counter on insert and by moveTask. A
          // number given on create or update could take one the counter hands
          // out next, after which no new task could be created in the project
          number: { tags: { behavior: "-attribute:insert -attribute:update" } },
        },
      },
      // Workspace project labels have no authorization plugin and no client
      // writes them, so they stay read-only until authorized mutations exist
      project_label: {
        tags: { behavior: "-insert -update -delete" },
      },
      project_project_label: {
        tags: { behavior: "-insert -update -delete" },
      },
    },
  },
});

export default SmartTagPlugin;
