/**
 * Runa's part of a person's "Download your data" archive, which Gatekeeper
 * assembles in the background and fetches from Runa
 * (`GET /account-export/:userId`, accountExportRoutes.ts).
 *
 * The document is written piece by piece: every table is read a page at a time
 * in key order and each page is serialized as it arrives, so a workspace with
 * years of tasks never has to sit in memory as one object.
 *
 * Every column is exported except credentials (token hashes, webhook signing
 * secrets) and links that open a stored file without signing in. Runa serves
 * task attachments and project images from an unauthenticated route keyed by
 * an unguessable storage path, so a link to one is a capability: those links
 * are dropped from rows and masked inside rich text (task descriptions,
 * comments) wherever they were pasted
 */

import {
  and,
  asc,
  eq,
  getTableColumns,
  gt,
  inArray,
  or,
  sql,
} from "drizzle-orm";

import { dbPool } from "lib/db/db";
import {
  apiToken,
  assignees,
  attachments,
  calendarFeedToken,
  columns,
  emojis,
  labels,
  notificationDigestQueue,
  notificationPreferences,
  posts,
  productProjectGrant,
  projectColumns,
  projectLabels,
  projectLinks,
  projectMedia,
  projectProjectLabels,
  projects,
  settings,
  taskLabels,
  tasks,
  userPreferences,
  users,
  webhookEndpoint,
} from "lib/db/schema";
import { storageKeyFromUrl } from "lib/media/util";

import type { SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

/** Rows read per query */
export const EXPORT_PAGE_SIZE = 1000;

type Db = typeof dbPool;

type Row = Record<string, unknown>;

/** One table's rows as they appear in the export */
interface Collection {
  /** Key in the exported document */
  key: string;
  table: PgTable;
  /** Rows of the table that belong in this part of the export */
  where: SQL;
  /** Properties that order the rows uniquely, for keyset paging */
  orderBy?: readonly string[];
  /** Columns never exported */
  omit?: readonly string[];
  /** Reshape a row before it is written (drop or mask a field) */
  transform?: (row: Row) => Row;
}

/* -------------------------------------------------------------------------- */
/* Values                                                                     */
/* -------------------------------------------------------------------------- */

/** ISO 8601 for a stored timestamp (Postgres text or a Date), else null */
const isoTimestamp = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const date =
    value instanceof Date
      ? value
      : // Postgres writes `2026-01-02 03:04:05.123456+00`; spell the offset
        // `+00:00` so every parser reads it
        new Date(
          String(value)
            .replace(" ", "T")
            .replace(/([+-]\d{2})$/, "$1:00"),
        );
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const isTimestampColumn = (column: PgColumn | undefined) =>
  column?.columnType === "PgTimestamp" ||
  column?.columnType === "PgTimestampString";

/** A stored-file link (absolute or relative) anywhere in a piece of text */
const STORED_FILE_LINK_RE =
  /(?:https?:\/\/[^\s"'<>()[\]]*)?\/api\/attachments\/file\/[^\s"'<>()[\]]+/g;

const STORED_FILE_PLACEHOLDER = "[attachment not included]";

/** Mask every stored-file link in a value, at any depth */
const maskStoredFileLinks = (value: unknown): unknown => {
  if (typeof value === "string")
    return value.replace(STORED_FILE_LINK_RE, STORED_FILE_PLACEHOLDER);
  if (Array.isArray(value)) return value.map(maskStoredFileLinks);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        maskStoredFileLinks(inner),
      ]),
    );
  }
  return value;
};

/**
 * A link kept only when it opens nothing private: not one of Runa's
 * stored-file links, and carrying no query or fragment (where a signature or
 * token would sit)
 */
const shareableUrl = (url: unknown): string | null =>
  typeof url === "string" &&
  url &&
  storageKeyFromUrl(url) === null &&
  !/[?#]/.test(url)
    ? url
    : null;

/** Only the scheme and host of a URL, null when it does not parse */
const urlOrigin = (url: unknown): string | null => {
  try {
    return new URL(String(url)).origin;
  } catch {
    return null;
  }
};

/* -------------------------------------------------------------------------- */
/* Rows                                                                       */
/* -------------------------------------------------------------------------- */

/** The columns of a table the export reads */
const exportedColumns = (
  table: PgTable,
  omit: readonly string[] = [],
): Record<string, PgColumn> =>
  Object.fromEntries(
    Object.entries(getTableColumns(table)).filter(
      ([name]) => !omit.includes(name),
    ),
  );

/** A stored row as exported: ISO timestamps, stored-file links masked */
const serializeRow = (
  row: Row,
  tableColumns: Record<string, PgColumn>,
  transform: (row: Row) => Row = (r) => r,
): Row => {
  const out: Row = {};
  for (const [name, value] of Object.entries(row)) {
    out[name] = isTimestampColumn(tableColumns[name])
      ? isoTimestamp(value)
      : value;
  }
  return maskStoredFileLinks(transform(out)) as Row;
};

/** Rows after `last` in the (possibly composite) key order */
const afterKey = (keys: PgColumn[], last: unknown[]): SQL =>
  keys.length === 1
    ? gt(keys[0], last[0])
    : sql`(${sql.join(keys, sql`, `)}) > (${sql.join(
        last.map((value) => sql`${value}`),
        sql`, `,
      )})`;

/**
 * Every row of a collection, a page at a time. Keyset paging (rows after the
 * last key read) keeps each query cheap however deep the table goes
 */
async function* pagedRows(
  db: Db,
  collection: Collection,
): AsyncGenerator<Row[]> {
  const { table, where, orderBy = ["id"], omit } = collection;
  const all = getTableColumns(table) as Record<string, PgColumn>;
  const keys = orderBy.map((name) => all[name]);
  const selected = exportedColumns(table, omit);

  let last: unknown[] | undefined;
  while (true) {
    const rows: Row[] = await db
      .select(selected)
      .from(table)
      .where(last ? and(where, afterKey(keys, last)) : where)
      .orderBy(...keys.map((key) => asc(key)))
      .limit(EXPORT_PAGE_SIZE);

    if (rows.length) {
      yield rows.map((row) => serializeRow(row, all, collection.transform));
    }
    if (rows.length < EXPORT_PAGE_SIZE) return;
    const lastRow = rows[rows.length - 1];
    last = orderBy.map((name) => lastRow[name]);
  }
}

/** A JSON array, written a page at a time */
async function* jsonArray(pages: AsyncIterable<Row[]>): AsyncGenerator<string> {
  yield "[";
  let first = true;
  for await (const page of pages) {
    const body = page.map((row) => JSON.stringify(row)).join(",");
    yield first ? body : `,${body}`;
    first = false;
  }
  yield "]";
}

/** `,"key":[...]` for each collection, in order */
async function* collectionChunks(
  db: Db,
  collections: readonly Collection[],
): AsyncGenerator<string> {
  for (const collection of collections) {
    yield `,${JSON.stringify(collection.key)}:`;
    yield* jsonArray(pagedRows(db, collection));
  }
}

/* -------------------------------------------------------------------------- */
/* The person                                                                 */
/* -------------------------------------------------------------------------- */

/** The person's Runa user, by their Gatekeeper id, if they ever used Runa */
export interface ExportProfile {
  id: string;
  profile: Row;
}

/**
 * The person's Runa profile, keyed by their Gatekeeper id. Read up front, so a
 * database that cannot be reached fails the request before any of the
 * document is sent
 */
export const findProfile = async (
  identityProviderId: string,
  db: Db = dbPool,
): Promise<ExportProfile | null> => {
  const userColumns = getTableColumns(users);
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.identityProviderId, identityProviderId))
    .limit(1);
  if (!user) return null;

  return {
    id: user.id,
    profile: serializeRow(user, userColumns, (row) => ({
      ...row,
      avatarUrl: shareableUrl(row.avatarUrl),
    })),
  };
};

/** Records tied to the person themself, in any workspace */
const userCollections = (userId: string): Collection[] => [
  {
    key: "notificationPreferences",
    table: notificationPreferences,
    where: eq(notificationPreferences.userId, userId),
  },
  {
    // Per-project view settings: hidden columns, pinned order, view mode
    key: "projectPreferences",
    table: userPreferences,
    where: eq(userPreferences.userId, userId),
  },
  {
    key: "assignments",
    table: assignees,
    where: eq(assignees.userId, userId),
    orderBy: ["taskId", "userId"],
  },
  {
    key: "authoredTasks",
    table: tasks,
    where: eq(tasks.authorId, userId),
  },
  {
    key: "comments",
    table: posts,
    where: eq(posts.authorId, userId),
  },
  {
    key: "reactions",
    table: emojis,
    where: eq(emojis.userId, userId),
  },
  {
    key: "uploadedAttachments",
    table: attachments,
    where: eq(attachments.authorId, userId),
    omit: ["storageKey", "url"],
    transform: attachmentMetadata,
  },
  {
    key: "calendarFeeds",
    table: calendarFeedToken,
    where: eq(calendarFeedToken.userId, userId),
    omit: ["tokenHash"],
  },
  {
    // Assignment emails batched for the next digest, not sent yet
    key: "pendingDigestNotifications",
    table: notificationDigestQueue,
    where: eq(notificationDigestQueue.userId, userId),
  },
];

async function* userChunks(
  db: Db,
  identityProviderId: string,
  profile: ExportProfile | null,
): AsyncGenerator<string> {
  yield `{"userId":${JSON.stringify(identityProviderId)}`;
  yield `,"profile":${JSON.stringify(profile?.profile ?? null)}`;

  if (profile) {
    yield* collectionChunks(db, userCollections(profile.id));
  } else {
    // Never used Runa: the same keys, empty
    for (const { key } of userCollections("")) {
      yield `,${JSON.stringify(key)}:[]`;
    }
  }

  yield "}";
}

/* -------------------------------------------------------------------------- */
/* The personal workspace                                                     */
/* -------------------------------------------------------------------------- */

/** An attachment's metadata without its stored-file thumbnail link */
function attachmentMetadata(row: Row): Row {
  const metadata = row.metadata as Record<string, unknown> | null;
  if (!metadata) return row;
  const { thumbnailUrl: _thumbnailUrl, ...rest } = metadata;
  return { ...row, metadata: rest };
}

/** A project without links that open its stored images */
const projectRow = (row: Row): Row => {
  const background = row.background as Record<string, unknown> | null;
  const { assetId: _assetId, ...backgroundRest } = background ?? {};
  return {
    ...row,
    image: shareableUrl(row.image),
    background: background ? backgroundRest : null,
  };
};

/** Everything a workspace holds, by its Gatekeeper organization id */
const workspaceCollections = (organizationId: string, db: Db): Collection[] => {
  const projectIds = db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.organizationId, organizationId));
  const taskIds = db
    .select({ id: tasks.id })
    .from(tasks)
    .innerJoin(projects, eq(tasks.projectId, projects.id))
    .where(eq(projects.organizationId, organizationId));
  const postIds = db
    .select({ id: posts.id })
    .from(posts)
    .innerJoin(tasks, eq(posts.taskId, tasks.id))
    .innerJoin(projects, eq(tasks.projectId, projects.id))
    .where(eq(projects.organizationId, organizationId));

  return [
    {
      key: "settings",
      table: settings,
      where: eq(settings.organizationId, organizationId),
    },
    {
      // Project statuses (the columns projects are grouped into)
      key: "projectStatuses",
      table: projectColumns,
      where: eq(projectColumns.organizationId, organizationId),
    },
    {
      key: "projectLabels",
      table: projectLabels,
      where: eq(projectLabels.organizationId, organizationId),
    },
    {
      key: "projects",
      table: projects,
      where: eq(projects.organizationId, organizationId),
      transform: projectRow,
    },
    {
      key: "projectProjectLabels",
      table: projectProjectLabels,
      where: inArray(projectProjectLabels.projectId, projectIds),
      orderBy: ["projectId", "projectLabelId"],
    },
    {
      key: "projectLinks",
      table: projectLinks,
      where: inArray(projectLinks.projectId, projectIds),
    },
    {
      // Uploaded project images (avatar, background): metadata only
      key: "projectImages",
      table: projectMedia,
      where: inArray(projectMedia.projectId, projectIds),
      omit: ["storageKey"],
    },
    {
      // Board columns (task statuses)
      key: "boardColumns",
      table: columns,
      where: inArray(columns.projectId, projectIds),
    },
    {
      // Workspace-wide labels and each project's own
      key: "labels",
      table: labels,
      where: or(
        eq(labels.organizationId, organizationId),
        inArray(labels.projectId, projectIds),
      ) as SQL,
    },
    {
      key: "tasks",
      table: tasks,
      where: inArray(tasks.projectId, projectIds),
    },
    {
      key: "taskAssignees",
      table: assignees,
      where: inArray(assignees.taskId, taskIds),
      orderBy: ["taskId", "userId"],
    },
    {
      key: "taskLabels",
      table: taskLabels,
      where: inArray(taskLabels.taskId, taskIds),
      orderBy: ["taskId", "labelId"],
    },
    {
      key: "comments",
      table: posts,
      where: inArray(posts.taskId, taskIds),
    },
    {
      key: "reactions",
      table: emojis,
      where: inArray(emojis.postId, postIds),
    },
    {
      key: "attachments",
      table: attachments,
      where: inArray(attachments.taskId, taskIds),
      omit: ["storageKey", "url"],
      transform: attachmentMetadata,
    },
    {
      // Name, scopes, and last use; Runa keeps only a hash of each token
      key: "apiTokens",
      table: apiToken,
      where: eq(apiToken.organizationId, organizationId),
      omit: ["tokenHash"],
    },
    {
      key: "calendarFeeds",
      table: calendarFeedToken,
      where: eq(calendarFeedToken.organizationId, organizationId),
      omit: ["tokenHash"],
    },
    {
      // Products connected to the workspace's projects (no secret is stored)
      key: "connectedProducts",
      table: productProjectGrant,
      where: eq(productProjectGrant.organizationId, organizationId),
    },
    {
      // The destination's site only (its full address can carry a secret),
      // and never the signing secret
      key: "webhookEndpoints",
      table: webhookEndpoint,
      where: eq(webhookEndpoint.organizationId, organizationId),
      omit: ["secret"],
      transform: (row) => ({ ...row, url: urlOrigin(row.url) }),
    },
  ];
};

async function* workspaceChunks(
  db: Db,
  organizationId: string,
): AsyncGenerator<string> {
  yield `{"organizationId":${JSON.stringify(organizationId)}`;
  yield* collectionChunks(db, workspaceCollections(organizationId, db));
  yield "}";
}

/* -------------------------------------------------------------------------- */
/* Document                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Tables left out on purpose: shared or system records that are not anyone's
 * data (the link preview cache, the authorization sync queue, the hashes of
 * deleted accounts, a product's retry receipts, which only pair a key it sent
 * with a task already exported) and the outgoing webhook delivery queue (copies of events about
 * data already exported). A test asserts every other table is exported
 */
export const NOT_EXPORTED_TABLES = [
  "deleted_identity",
  "link_unfurl",
  "product_task_request",
  "warden_sync_queue",
  "webhook_delivery",
] as const;

/** Every table this export reads, for the coverage test */
export const exportedTables = (): PgTable[] => [
  users,
  ...userCollections("").map((c) => c.table),
  ...workspaceCollections("", dbPool).map((c) => c.table),
];

/** What the export leaves out, and how the holder can get it */
export const NOT_INCLUDED: ReadonlyArray<{ what: string; how: string }> = [
  {
    what: "Files attached to tasks and comments, and uploaded project images. Each attachment is listed by name, type, and size, but links to the files are left out (and masked in task descriptions and comments) because anyone holding one could open the file without signing in",
    how: "Open the task or project in Runa and download each file",
  },
  {
    what: "API tokens, calendar feed links, and webhook signing secrets. Runa keeps only a fingerprint of each token and feed link, so they cannot be recovered; each is listed by name, scope, and last use. Webhook destinations are listed by site only, because a destination address can itself carry a secret",
    how: "Create a new token or feed link in Runa, and see full webhook addresses in your workspace settings",
  },
  {
    what: "The delivery log of outgoing webhooks. Each delivery is a copy of an event about data already in this export",
    how: "Not available",
  },
  {
    what: "Task activity history (who changed what, and when)",
    how: "Open a task in Runa to see its activity",
  },
  {
    what: "Projects and tasks in team workspaces. Your assignments, comments, reactions, uploads, and tasks you created there are listed under user",
    how: "Ask an admin of that workspace for a copy",
  },
];

interface ExportDocumentInput {
  /** The person's Gatekeeper user id */
  userId: string;
  /** Their Runa profile, from findProfile */
  profile: ExportProfile | null;
  /** Gatekeeper organization id of the person's personal workspace */
  personalWorkspaceId?: string;
  exportedAt?: Date;
  db?: Db;
}

/**
 * The export document as a sequence of JSON text pieces that concatenate to
 * one valid JSON value:
 * `{ product, exportedAt, user, workspace, notIncluded }`
 */
export async function* exportDocumentChunks({
  userId,
  profile,
  personalWorkspaceId,
  exportedAt = new Date(),
  db = dbPool,
}: ExportDocumentInput): AsyncGenerator<string> {
  yield `{"product":"Runa","exportedAt":${JSON.stringify(exportedAt.toISOString())}`;
  yield `,"user":`;
  yield* userChunks(db, userId, profile);
  yield `,"workspace":`;

  if (personalWorkspaceId) yield* workspaceChunks(db, personalWorkspaceId);
  else yield "null";

  yield `,"notIncluded":${JSON.stringify(NOT_INCLUDED)}}`;
}
