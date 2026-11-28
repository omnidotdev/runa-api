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
        },
      },
    },
  },
});

export default SmartTagPlugin;
