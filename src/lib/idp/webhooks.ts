/**
 * IDP (Identity Provider) webhook handler.
 *
 * Receives organization lifecycle events from the IDP.
 * Deletes a workspace's data when its organization is deleted, and revokes
 * API tokens whose issuing access has ended.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { eq } from "drizzle-orm";
import { Elysia, t } from "elysia";

import { invalidatePermissionCache } from "lib/authz";
import { IDP_WEBHOOK_SECRET } from "lib/config/env.config";
import { dbPool } from "lib/db/db";
import { users } from "lib/db/schema";
import { checkOrganizationLimit } from "lib/entitlements";
import { FEATURE_KEYS } from "lib/graphql/plugins/authorization/constants";
import { deleteWorkspace } from "lib/idp/deleteWorkspace";
import { errorSummary } from "lib/idp/errorSummary";
import fetchMemberCounts from "lib/idp/memberCounts";
import { ensureOrganizationProvisioned } from "lib/idp/provisionOrganization";
import {
  revokeMemberApiTokens,
  revokeOrganizationApiTokens,
  revokeUserApiTokens,
} from "lib/tokens/apiTokens";

interface OrganizationCreatedPayload {
  eventType: "organization.created";
  organizationId: string;
  organizationType: "personal" | "team";
  timestamp: string;
}

interface OrganizationDeletedPayload {
  eventType: "organization.deleted";
  organizationId: string;
  deletedAt: string;
  timestamp: string;
}

interface MemberAddedPayload {
  eventType: "member.added";
  organizationId: string;
  userId: string;
  role: "owner" | "admin" | "member";
  timestamp: string;
}

interface MemberRemovedPayload {
  eventType: "member.removed";
  organizationId: string;
  userId: string;
  timestamp: string;
}

interface MemberRoleChangedPayload {
  eventType: "member.role_changed";
  organizationId: string;
  userId: string;
  oldRole: "owner" | "admin" | "member";
  newRole: "owner" | "admin" | "member";
  timestamp: string;
}

interface UserDeletedPayload {
  eventType: "user.deleted";
  userId: string;
  deletedAt: string;
  timestamp: string;
}

type IdpWebhookPayload =
  | OrganizationCreatedPayload
  | OrganizationDeletedPayload
  | MemberAddedPayload
  | MemberRemovedPayload
  | MemberRoleChangedPayload
  | UserDeletedPayload;

/**
 * Verify HMAC-SHA256 signature from IDP.
 */
const verifySignature = (
  payload: string,
  signature: string,
  secret: string,
): boolean => {
  try {
    const expectedSignature = createHmac("sha256", secret)
      .update(payload)
      .digest("hex");

    const signatureBuffer = Buffer.from(signature, "hex");
    const expectedBuffer = Buffer.from(expectedSignature, "hex");

    if (signatureBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return timingSafeEqual(signatureBuffer, expectedBuffer);
  } catch {
    return false;
  }
};

/** Ids the identity provider issues; anything else is refused before touching data */
const ENTITY_ID = /^[A-Za-z0-9_-]{1,128}$/;

const isEntityId = (id: unknown): id is string =>
  typeof id === "string" && ENTITY_ID.test(id);

/**
 * IDP webhook receiver.
 * Receives organization lifecycle events from the identity provider. A
 * delivery that fails while being handled is answered with a 500 so it is
 * retried; every handler is idempotent, so a retry or duplicate is harmless
 */
const idpWebhook = new Elysia({ prefix: "/webhooks" }).post(
  "/idp",
  async ({ body: rawBody, headers, set }) => {
    const signature = headers["x-idp-signature"];
    const eventType = headers["x-idp-event"];

    // Fail closed: without a configured secret the caller cannot be
    // authenticated, so reject rather than process an unverified webhook
    if (!IDP_WEBHOOK_SECRET) {
      console.warn(
        "IDP_WEBHOOK_SECRET not set, rejecting unverifiable webhook",
      );
      set.status = 503;
      return { error: "Webhook secret not configured" };
    }

    if (!signature) {
      set.status = 401;
      return { error: "Missing signature" };
    }

    if (
      typeof rawBody !== "string" ||
      !verifySignature(rawBody, signature, IDP_WEBHOOK_SECRET)
    ) {
      set.status = 401;
      return { error: "Invalid signature" };
    }

    let body: IdpWebhookPayload;
    try {
      body = JSON.parse(rawBody) as IdpWebhookPayload;
    } catch {
      set.status = 400;
      return { error: "Invalid body" };
    }

    if (typeof body !== "object" || body === null) {
      set.status = 400;
      return { error: "Invalid body" };
    }

    // An event that names a workspace or account must name a real one: an id
    // reaches deletions and storage prefixes
    if (
      body.eventType === "organization.deleted" &&
      !isEntityId(body.organizationId)
    ) {
      set.status = 400;
      return { error: "Invalid organizationId" };
    }

    if (body.eventType === "user.deleted" && !isEntityId(body.userId)) {
      set.status = 400;
      return { error: "Invalid userId" };
    }

    try {
      // biome-ignore lint/suspicious/noConsole: webhook logging
      console.log(
        `IDP event received: ${body.eventType}${
          "organizationId" in body ? ` for org ${body.organizationId}` : ""
        }${"userId" in body && body.eventType === "user.deleted" ? ` for user ${body.userId}` : ""}`,
      );

      switch (body.eventType) {
        case "organization.created":
          await handleOrganizationCreated(body);
          break;
        case "organization.deleted":
          await handleOrganizationDeleted(body);
          break;
        case "member.added": {
          const result = await handleMemberAdded(body);
          if (result?.blocked) {
            set.status = 403;
            return { error: result.reason };
          }
          break;
        }
        case "member.removed":
          await handleMemberRemoved(body);
          break;
        case "member.role_changed": {
          const result = await handleMemberRoleChanged(body);
          if (result?.blocked) {
            set.status = 403;
            return { error: result.reason };
          }
          break;
        }
        case "user.deleted":
          await handleUserDeleted(body);
          break;
        default:
          console.warn(`Unknown IDP event type: ${eventType}`);
      }

      set.status = 200;
      return { received: true };
    } catch (err) {
      console.error("Error processing IDP webhook:", errorSummary(err));
      set.status = 500;
      return { error: "Internal Server Error" };
    }
  },
  {
    // The signature covers the exact bytes sent, so read them unparsed
    parse: "text",
    headers: t.Object({
      "x-idp-signature": t.Optional(t.String()),
      "x-idp-event": t.Optional(t.String()),
    }),
  },
);

/**
 * Handle organization created event.
 * Provisions default project columns and settings for the organization.
 */
async function handleOrganizationCreated(
  payload: OrganizationCreatedPayload,
): Promise<void> {
  await ensureOrganizationProvisioned(payload.organizationId);
}

/**
 * Handle organization deleted event.
 * Revokes the workspace's API tokens, then deletes everything Runa keeps for
 * it (see `deleteWorkspace`): projects with their tasks, comments,
 * attachments and the rest, statuses, labels, product grants, outbound
 * webhooks, feed tokens, queued digests, tokens, tuples, stored objects and
 * search documents. The event is final (sent only once the identity
 * provider's own restore window has passed), so nothing is kept. If objects
 * or search documents cannot be removed, the delivery fails and the
 * workspace's settings tombstone stays for the purge sweep to finish
 */
async function handleOrganizationDeleted(
  payload: OrganizationDeletedPayload,
): Promise<void> {
  const { organizationId } = payload;

  const revoked = await revokeOrganizationApiTokens(organizationId);

  // Throws when stored objects or search documents could not be removed, so
  // the delivery is retried; the retry (or the purge sweep) deletes no rows
  // and finishes the rest
  const { rows, objects } = await deleteWorkspace(dbPool, organizationId);

  // Receipt line: opaque ids and counts only
  // biome-ignore lint/suspicious/noConsole: webhook logging
  console.log(
    JSON.stringify({
      type: "idp_webhook_processed",
      event: "organization.deleted",
      organizationId,
      tokensRevoked: revoked,
      rowsDeleted: rows,
      objectsDeleted: objects,
    }),
  );
}

/** Result from a handler that can block the action */
interface HandlerResult {
  blocked: boolean;
  reason: string;
}

/**
 * Handle member added event.
 * Enforces max_members entitlement, then invalidates permission cache.
 */
async function handleMemberAdded(
  payload: MemberAddedPayload,
): Promise<HandlerResult | undefined> {
  const { organizationId, userId, role } = payload;

  // Enforce max_members limit
  const counts = await fetchMemberCounts(organizationId);

  if (counts) {
    const withinLimit = await checkOrganizationLimit(
      organizationId,
      FEATURE_KEYS.MAX_MEMBERS,
      counts.totalMembers,
    );

    if (!withinLimit) {
      console.warn(
        `Member add blocked for org ${organizationId}: max_members exceeded (${counts.totalMembers} members)`,
      );
      return {
        blocked: true,
        reason: "Organization has reached its member limit",
      };
    }
  }

  invalidatePermissionCache(`${userId}:organization:${organizationId}:`);

  // biome-ignore lint/suspicious/noConsole: webhook logging
  console.log(
    `Member ${userId} added to org ${organizationId} with role ${role} - cache invalidated`,
  );
}

/**
 * Handle member removed event.
 * Revokes the API tokens the member created in that workspace, then
 * invalidates permission cache for the affected user.
 */
async function handleMemberRemoved(
  payload: MemberRemovedPayload,
): Promise<void> {
  const { organizationId, userId } = payload;

  const revoked = await revokeMemberApiTokens(organizationId, userId);
  if (revoked > 0) {
    // biome-ignore lint/suspicious/noConsole: webhook logging
    console.log(
      `Revoked ${revoked} API token(s) created by ${userId} in org ${organizationId}`,
    );
  }

  invalidatePermissionCache(`${userId}:organization:${organizationId}:`);

  // Also invalidate project-level permissions for this user
  // Since we can't enumerate all projects, invalidate all permissions for user
  invalidatePermissionCache(`${userId}:`);

  // biome-ignore lint/suspicious/noConsole: webhook logging
  console.log(
    `Member ${userId} removed from org ${organizationId} - cache invalidated`,
  );
}

/**
 * Handle member role changed event.
 * Enforces max_admins entitlement when promoting to admin/owner, then invalidates permission cache.
 */
async function handleMemberRoleChanged(
  payload: MemberRoleChangedPayload,
): Promise<HandlerResult | undefined> {
  const { organizationId, userId, oldRole, newRole } = payload;

  // Enforce max_admins when promoting to admin or owner
  const isPromotion =
    (newRole === "admin" || newRole === "owner") &&
    oldRole !== "admin" &&
    oldRole !== "owner";

  if (isPromotion) {
    const counts = await fetchMemberCounts(organizationId);

    if (counts) {
      const withinLimit = await checkOrganizationLimit(
        organizationId,
        FEATURE_KEYS.MAX_ADMINS,
        counts.totalAdmins,
      );

      if (!withinLimit) {
        console.warn(
          `Role change blocked for org ${organizationId}: max_admins exceeded (${counts.totalAdmins} admins)`,
        );
        return {
          blocked: true,
          reason: "Organization has reached its admin limit",
        };
      }
    }
  }

  invalidatePermissionCache(`${userId}:`);

  // biome-ignore lint/suspicious/noConsole: webhook logging
  console.log(
    `Member ${userId} role changed in org ${organizationId}: ${oldRole} → ${newRole} - cache invalidated`,
  );
}

/**
 * Handle user deleted event.
 * Revokes every API token the user created, then deletes the local user
 * record (cascades to user preferences).
 * This is a hard delete since the user has been removed from the IDP.
 */
async function handleUserDeleted(payload: UserDeletedPayload): Promise<void> {
  const { userId } = payload;

  try {
    // Invalidate all cached permissions for this user first
    invalidatePermissionCache(`${userId}:`);

    const revoked = await revokeUserApiTokens(userId);
    if (revoked > 0) {
      // biome-ignore lint/suspicious/noConsole: webhook logging
      console.log(`Revoked ${revoked} API token(s) created by ${userId}`);
    }

    // Delete the user record (cascades to user_preferences via FK)
    const result = await dbPool
      .delete(users)
      .where(eq(users.identityProviderId, userId))
      .returning({ id: users.id });

    if (result.length > 0) {
      // biome-ignore lint/suspicious/noConsole: webhook logging
      console.log(
        `Deleted user ${result[0].id} (IDP user ${userId} was deleted)`,
      );
    } else {
      // biome-ignore lint/suspicious/noConsole: webhook logging
      console.log(
        `No local user found for IDP user ${userId} (may not exist in this app)`,
      );
    }
  } catch (err) {
    console.error(
      `Failed to delete user for IDP user ${userId}:`,
      errorSummary(err),
    );
    throw err;
  }
}

export default idpWebhook;
