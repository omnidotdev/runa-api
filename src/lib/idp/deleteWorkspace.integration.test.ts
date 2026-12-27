import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import { createOpsAlerter } from "lib/alerts/opsAlert";
import * as schema from "lib/db/schema";
import { backfillDeletedWorkspaces } from "./backfillDeletedWorkspaces";
import {
  PURGED_ORGANIZATION_TABLES,
  PURGE_PENDING_REASON,
  PURGE_STALL_AFTER_MS,
  deleteWorkspace,
  deleteWorkspaceRows,
  reportStalledWorkspacePurges,
  sweepPendingWorkspacePurges,
} from "./deleteWorkspace";

/**
 * Tables with no `organization_id` and no cascading path to one, and why the
 * workspace deletion does not need to reach them
 */
const NOT_WORKSPACE_OWNED: Record<string, string> = {
  deleted_identity: "hashes of deleted accounts, not tied to any tenant",
  user: "an account, removed by user.deleted, not by a workspace",
  notification_preference: "an account's settings, cascades from user",
  link_unfurl: "a shared per-URL preview cache, not tied to any tenant",
  warden_sync_queue: "an operational queue of authorization tuple changes",
  webhook_delivery:
    "keyed by endpoint without a foreign key; deleted through its workspace's endpoints",
};

/**
 * Workspace deletion against a real, migrated Postgres, the way production
 * runs it: outside a GraphQL request, as a login role that is not a
 * superuser. Every kind of workspace row is seeded for a doomed workspace and
 * a bystander; the doomed one must disappear completely and the bystander
 * must not lose a row. Then row-level security is forced on, to prove a
 * policy can never turn the deletion into a silent no-op.
 *
 * Runs in a fresh database it creates (and drops) through the Postgres at
 * `DELETION_TEST_DATABASE_URL`, connected as a role that may create databases
 * and roles. Skipped when the variable is unset
 */
const ADMIN_URL = process.env.DELETION_TEST_DATABASE_URL;

const DATABASE = `runa_deletion_${randomBytes(4).toString("hex")}`;
const ROLE = `runa_deletion_${randomBytes(4).toString("hex")}`;
const PASSWORD = randomUUID();

const DOOMED = `org-doomed-${randomUUID()}`;
const BYSTANDER = `org-bystander-${randomUUID()}`;

/** Tables keyed by the workspace, and tables reached only through a parent */
const COUNTED = {
  byOrganization: [
    "api_token",
    "attachment",
    "calendar_feed_token",
    "label",
    "notification_digest_queue",
    "product_project_grant",
    "project",
    "project_column",
    "project_label",
    "project_media",
    "settings",
    "webhook_endpoint",
  ],
  byProject: [
    "column",
    "project_link",
    "project_project_label",
    "user_preference",
  ],
  byTask: ["assignee", "post", "task_label", "product_task_request"],
  byPost: ["emoji"],
} as const;

const urlFor = (base: string, database: string, user?: string) => {
  const url = new URL(base);
  url.pathname = `/${database}`;
  if (user) {
    url.username = user;
    url.password = PASSWORD;
  }
  return url.toString();
};

describe.skipIf(!ADMIN_URL)("workspace deletion against Postgres", () => {
  let server: Pool;
  let admin: Pool;
  let app: Pool;
  let appDb: Parameters<typeof deleteWorkspaceRows>[0];

  /** Rows of a workspace in a table, counted as the admin (bypasses RLS) */
  const count = async (table: string, organizationId: string) => {
    const where = (COUNTED.byOrganization as readonly string[]).includes(table)
      ? `organization_id = $1`
      : (COUNTED.byProject as readonly string[]).includes(table)
        ? `project_id in (select id from project where organization_id = $1)`
        : (COUNTED.byTask as readonly string[]).includes(table)
          ? `task_id in (select t.id from task t join project p on p.id = t.project_id where p.organization_id = $1)`
          : `post_id in (select po.id from post po join task t on t.id = po.task_id join project p on p.id = t.project_id where p.organization_id = $1)`;
    const { rows } = await admin.query(
      `select count(*)::int as n from "${table}" where ${where}`,
      [organizationId],
    );
    return rows[0].n as number;
  };

  const allTables = [
    ...COUNTED.byOrganization,
    ...COUNTED.byProject,
    ...COUNTED.byTask,
    ...COUNTED.byPost,
  ];

  const countAll = async (organizationId: string) =>
    Object.fromEntries(
      await Promise.all(
        allTables.map(
          async (table) => [table, await count(table, organizationId)] as const,
        ),
      ),
    );

  /** Seed one row in every kind of workspace table */
  const seed = async (organizationId: string, userId: string) => {
    const db = drizzle({ client: admin, schema, casing: "snake_case" });

    await db.insert(schema.settings).values({ organizationId });
    const [status] = await db
      .insert(schema.projectColumns)
      .values({ title: "Planned", organizationId, index: "a0" })
      .returning();
    const [project] = await db
      .insert(schema.projects)
      .values({
        name: "Doomed",
        prefix: "DM",
        slug: `p-${randomUUID()}`,
        organizationId,
        projectColumnId: status!.id,
        columnIndex: "a0",
      })
      .returning();
    const projectId = project!.id;
    const [column] = await db
      .insert(schema.columns)
      .values({ title: "Todo", projectId, index: "a0" })
      .returning();
    const [task] = await db
      .insert(schema.tasks)
      .values({
        content: "Task",
        description: "",
        authorId: userId,
        projectId,
        columnId: column!.id,
        columnIndex: "a0",
      })
      .returning();
    const taskId = task!.id;
    const [post] = await db
      .insert(schema.posts)
      .values({ description: "Comment", authorId: userId, taskId })
      .returning();
    await db
      .insert(schema.emojis)
      .values({ emoji: "+1", postId: post!.id, userId });
    await db.insert(schema.assignees).values({ taskId, userId });
    const [projectLabel] = await db
      .insert(schema.labels)
      .values({ name: "Bug", color: "red", projectId })
      .returning();
    await db
      .insert(schema.labels)
      .values({ name: "Org", color: "blue", organizationId });
    await db
      .insert(schema.taskLabels)
      .values({ taskId, labelId: projectLabel!.id });
    await db.insert(schema.attachments).values({
      taskId,
      authorId: userId,
      organizationId,
      filename: "a.png",
      mimeType: "image/png",
      fileSize: 1,
      kind: "image",
      storageKey: `runa/${organizationId}/${taskId}/a.png`,
      url: `/api/attachments/file/runa/${organizationId}/${taskId}/a.png`,
    });
    await db.insert(schema.projectMedia).values({
      projectId,
      organizationId,
      slot: "avatar",
      storageKey: `runa/${organizationId}/avatars/${randomUUID()}.png`,
      fileSize: 1,
    });
    await db
      .insert(schema.projectLinks)
      .values({ projectId, url: "https://example.com" });
    const [workspaceLabel] = await db
      .insert(schema.projectLabels)
      .values({ name: "Team", color: "green", organizationId })
      .returning();
    await db
      .insert(schema.projectProjectLabels)
      .values({ projectId, projectLabelId: workspaceLabel!.id });
    await db.insert(schema.userPreferences).values({ userId, projectId });
    await db.insert(schema.calendarFeedToken).values({
      organizationId,
      projectId,
      tokenHash: randomUUID(),
      createdBy: randomUUID(),
    });
    const [grant] = await db
      .insert(schema.productProjectGrant)
      .values({
        organizationId,
        projectId,
        columnId: column!.id,
        product: "halcyon",
        grantedBy: randomUUID(),
      })
      .returning();
    await db
      .insert(schema.productTaskRequest)
      .values({ grantId: grant!.id, idempotencyKey: randomUUID(), taskId });
    const [endpoint] = await db
      .insert(schema.webhookEndpoint)
      .values({
        organizationId,
        url: "https://example.com/hook",
        secret: "secret",
        createdBy: randomUUID(),
      })
      .returning();
    await db.insert(schema.webhookDelivery).values({
      endpointId: endpoint!.id,
      eventId: randomUUID(),
      eventType: "runa.task.updated",
      payload: "{}",
    });
    await db.insert(schema.notificationDigestQueue).values({
      userId,
      organizationId,
      payload: { taskTitle: "Task" },
    });
    await db.insert(schema.apiToken).values({
      organizationId,
      name: "CI",
      tokenHash: randomUUID(),
      scopes: ["task:read"],
      createdBy: randomUUID(),
    });

    return { endpointId: endpoint!.id };
  };

  let userId: string;
  let doomedEndpoint: string;

  beforeAll(async () => {
    // Dropping the database at the end terminates any backend still attached,
    // which a pool reports as an error event; without a listener that event
    // is thrown and fails the run
    server = new Pool({ connectionString: ADMIN_URL });
    server.on("error", () => {});
    await server.query(`create database ${DATABASE}`);

    admin = new Pool({ connectionString: urlFor(ADMIN_URL!, DATABASE) });
    admin.on("error", () => {});
    await migrate(drizzle(admin), {
      migrationsFolder: "src/generated/drizzle",
    });

    await admin.query(`create role ${ROLE} login password '${PASSWORD}'`);
    await admin.query(`grant usage on schema public to ${ROLE}`);
    await admin.query(
      `grant select, insert, update, delete on all tables in schema public to ${ROLE}`,
    );

    const [user] = await drizzle({
      client: admin,
      schema,
      casing: "snake_case",
    })
      .insert(schema.users)
      .values({
        identityProviderId: randomUUID(),
        name: "Member",
        email: `${randomUUID()}@example.com`,
      })
      .returning();
    userId = user!.id;

    ({ endpointId: doomedEndpoint } = await seed(DOOMED, userId));
    await seed(BYSTANDER, userId);

    app = new Pool({ connectionString: urlFor(ADMIN_URL!, DATABASE, ROLE) });
    app.on("error", () => {});
    appDb = drizzle({ client: app, schema, casing: "snake_case" });
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();

    // Wait for the closed connections to leave the server, so the drop below
    // has nothing to terminate
    for (let i = 0; i < 50; i++) {
      const { rows } = await server.query(
        `select count(*)::int as n from pg_stat_activity where datname = $1`,
        [DATABASE],
      );
      if (rows[0].n === 0) break;
      await Bun.sleep(100);
    }

    await server?.query(`drop database if exists ${DATABASE} with (force)`);
    await server?.query(`drop role if exists ${ROLE}`);
    await server?.end();
  });

  test("refuses, rather than silently deleting nothing, when row-level security filters the rows", async () => {
    await admin.query(`alter table project enable row level security`);
    await admin.query(`alter table project force row level security`);
    await admin.query(
      `create policy project_scoped on project using (organization_id = current_setting('runa.organization_id', true))`,
    );

    try {
      // Without the guard the policy hides every row: zero rows, no error
      const silent = await app.query(
        `delete from project where organization_id = $1`,
        [DOOMED],
      );
      expect(silent.rowCount).toBe(0);

      const refusal = await deleteWorkspaceRows(appDb, DOOMED).then(
        () => null,
        (err: unknown) => err as Error & { cause?: Error },
      );
      expect(refusal).not.toBeNull();
      expect(`${refusal?.message} ${refusal?.cause?.message ?? ""}`).toContain(
        "row-level security",
      );

      // And the refused transaction left everything in place
      expect(await count("project", DOOMED)).toBe(1);
      expect(await count("settings", DOOMED)).toBe(1);
    } finally {
      await admin.query(`drop policy project_scoped on project`);
      await admin.query(`alter table project no force row level security`);
      await admin.query(`alter table project disable row level security`);
    }
  });

  test("every table keyed by a workspace is covered by the deletion", async () => {
    const { rows } = await admin.query(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'organization_id'
        order by table_name`,
    );
    const keyed = rows.map((row: { table_name: string }) => row.table_name);

    expect(keyed.length).toBeGreaterThan(0);
    // A table added later with an organization_id column fails here until
    // the deletion removes it too
    expect(
      keyed.filter((table) => !PURGED_ORGANIZATION_TABLES.includes(table)),
    ).toEqual([]);
  });

  test("every other table cascades from a workspace table or is named as not workspace-owned", async () => {
    const { rows: tables } = await admin.query(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    const { rows: keyedRows } = await admin.query(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'organization_id'`,
    );
    // child -> parent, for foreign keys that delete the child with the parent
    const { rows: cascades } = await admin.query(
      `select child.relname as child, parent.relname as parent
         from pg_constraint c
         join pg_class child on child.oid = c.conrelid
         join pg_class parent on parent.oid = c.confrelid
         join pg_namespace n on n.oid = child.relnamespace
        where c.contype = 'f' and c.confdeltype = 'c' and n.nspname = 'public'`,
    );

    const reached = new Set<string>(
      keyedRows.map((row: { table_name: string }) => row.table_name),
    );
    for (let grew = true; grew; ) {
      grew = false;
      for (const { child, parent } of cascades as {
        child: string;
        parent: string;
      }[]) {
        if (reached.has(parent) && !reached.has(child)) {
          reached.add(child);
          grew = true;
        }
      }
    }

    const uncovered = tables
      .map((row: { table_name: string }) => row.table_name)
      .filter((table) => !reached.has(table) && !(table in NOT_WORKSPACE_OWNED))
      .sort();

    // A new table must key by workspace, cascade from one that does, or be
    // added to NOT_WORKSPACE_OWNED with its reason
    expect(uncovered).toEqual([]);
  });

  test("deletes every row of the workspace and none of another's, keeping a tombstone", async () => {
    const before = await countAll(DOOMED);
    for (const table of allTables) expect(before[table]).toBeGreaterThan(0);
    const bystanderBefore = await countAll(BYSTANDER);

    const { projectIds, rows } = await deleteWorkspaceRows(appDb, DOOMED, true);

    expect(projectIds).toHaveLength(1);
    expect(rows.project).toBe(1);
    expect(rows.notification_digest_queue).toBe(1);

    // The tuple deletions were staged in the same transaction, so a process
    // dying after the commit cannot lose them
    const { rows: staged } = await admin.query(
      `select operation, payload from warden_sync_queue`,
    );
    expect(staged).toHaveLength(1);
    expect(staged[0].operation).toBe("delete");
    expect(staged[0].payload).toEqual([
      {
        user: `organization:${DOOMED}`,
        relation: "organization",
        object: `workspace:${DOOMED}`,
      },
      {
        user: `workspace:${DOOMED}`,
        relation: "workspace",
        object: `project:${projectIds[0]}`,
      },
    ]);

    const after = await countAll(DOOMED);
    for (const table of allTables) {
      expect(after[table]).toBe(table === "settings" ? 1 : 0);
    }

    // The settings row stays as the tombstone until objects and search are done
    const { rows: tombstone } = await admin.query(
      `select deleted_at, deletion_reason from settings where organization_id = $1`,
      [DOOMED],
    );
    expect(tombstone[0].deleted_at).not.toBeNull();
    expect(tombstone[0].deletion_reason).toBe(PURGE_PENDING_REASON);

    const { rows: deliveries } = await admin.query(
      `select count(*)::int as n from webhook_delivery where endpoint_id = $1`,
      [doomedEndpoint],
    );
    expect(deliveries[0].n).toBe(0);

    // The bystander keeps every row, and so does the member's account
    expect(await countAll(BYSTANDER)).toEqual(bystanderBefore);
    const { rows: users } = await admin.query(
      `select count(*)::int as n from "user" where id = $1`,
      [userId],
    );
    expect(users[0].n).toBe(1);
  });

  test("keeps the tombstone while objects cannot be deleted, and the sweep finishes later", async () => {
    const failing = {
      deleteObjects: async () => {
        throw new Error("storage unavailable");
      },
      deleteSearchDocuments: async () => {},
    };
    await expect(deleteWorkspace(appDb, DOOMED, failing)).rejects.toThrow();
    expect(await count("settings", DOOMED)).toBe(1);

    const steps = {
      deleteObjects: async () => 0,
      deleteSearchDocuments: async () => {},
    };

    // Still inside the delivery's lease: the sweep leaves it alone
    expect(await sweepPendingWorkspacePurges(appDb, steps)).toBe(0);
    expect(await count("settings", DOOMED)).toBe(1);

    // Past the lease it is claimed and finished
    expect(
      await sweepPendingWorkspacePurges(appDb, steps, {
        now: Date.now() + 60 * 60 * 1000,
      }),
    ).toBe(1);
    expect(await count("settings", DOOMED)).toBe(0);
    expect(await count("settings", BYSTANDER)).toBe(1);
  });

  test("a purge pending for over a day is logged and emails the operators at most once a day", async () => {
    const stuck = `org-stuck-${randomUUID()}`;
    const recent = `org-recent-${randomUUID()}`;
    await admin.query(
      `insert into settings (organization_id, deleted_at, deletion_reason) values
         ($1, $3, $5), ($2, $4, $5)`,
      [
        stuck,
        recent,
        new Date(Date.now() - 30 * 3_600_000).toISOString(),
        new Date(Date.now() - 3_600_000).toISOString(),
        PURGE_PENDING_REASON,
      ],
    );

    const emails: string[] = [];
    let clock = Date.now();
    const alert = createOpsAlerter({
      service: "runa",
      config: {
        apiUrl: "https://herald.test",
        apiKey: "k",
        to: "a@b",
        from: "c@d",
      },
      fetch: (async (_url: string, init: RequestInit) => {
        emails.push(String(init.body));
        return new Response("{}");
      }) as unknown as typeof fetch,
      now: () => new Date(clock),
    });

    const errors: string[] = [];
    const errorSpy = spyOn(console, "error").mockImplementation((line) => {
      errors.push(String(line));
    });
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});

    try {
      // A day of sweep passes, every 15 minutes
      expect(await reportStalledWorkspacePurges(appDb, alert, clock)).toBe(1);
      for (let pass = 1; pass < 96; pass++) {
        clock += 15 * 60_000;
        await reportStalledWorkspacePurges(appDb, alert, clock);
      }
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(emails).toHaveLength(1);
    expect(emails[0]).toContain(stuck);
    expect(emails[0]).not.toContain(recent);
    expect(errors[0]).toContain(`${stuck}: purge pending for 30h`);
    expect(PURGE_STALL_AFTER_MS).toBe(24 * 60 * 60 * 1000);

    await admin.query(
      `delete from settings where organization_id = any($1::text[])`,
      [[stuck, recent]],
    );
  });

  test("the sweep finishes the longest-waiting purges first", async () => {
    const older = `org-older-${randomUUID()}`;
    const newer = `org-newer-${randomUUID()}`;
    await admin.query(
      `insert into settings (organization_id, deleted_at, deletion_reason, updated_at) values
         ($1, now(), $3, now() - interval '5 hours'), ($2, now(), $3, now() - interval '2 hours')`,
      [older, newer, PURGE_PENDING_REASON],
    );

    const steps = {
      deleteObjects: async () => 0,
      deleteSearchDocuments: async () => {},
    };
    expect(await sweepPendingWorkspacePurges(appDb, steps, { limit: 1 })).toBe(
      1,
    );
    expect(await count("settings", older)).toBe(0);
    expect(await count("settings", newer)).toBe(1);

    expect(await sweepPendingWorkspacePurges(appDb, steps, { limit: 1 })).toBe(
      1,
    );
    expect(await count("settings", newer)).toBe(0);
  });

  test("is idempotent: a redelivery deletes nothing and leaves no tombstone", async () => {
    const result = await deleteWorkspace(appDb, DOOMED, {
      deleteObjects: async () => 0,
      deleteSearchDocuments: async () => {},
    });

    expect(result.projects).toBe(0);
    for (const deleted of Object.values(result.rows)) expect(deleted).toBe(0);
    expect(await count("settings", DOOMED)).toBe(0);

    // And stages no second set of tuple deletions
    await deleteWorkspaceRows(appDb, DOOMED, true);
    const { rows: staged } = await admin.query(
      `select count(*)::int as n from warden_sync_queue`,
    );
    expect(staged[0].n).toBe(1);
    await admin.query(`delete from settings where organization_id = $1`, [
      DOOMED,
    ]);
  });

  test("the backfill checks each marked workspace with the identity provider first", async () => {
    const live = `org-live-marked-${randomUUID()}`;
    const gone = `org-gone-${randomUUID()}`;
    const orphaned = `org-orphaned-${randomUUID()}`;
    const unknown = `org-unknown-${randomUUID()}`;
    for (const org of [live, gone, orphaned, unknown]) await seed(org, userId);

    await admin.query(
      `update settings set deleted_at = now(), deletion_reason = case
         when organization_id = $2 then 'orphaned' else 'organization_deleted' end
       where organization_id = any($1::text[])`,
      [[live, gone, orphaned, unknown], orphaned],
    );

    const orgExists = async (org: string) => {
      if (org === unknown) throw new Error("identity provider unavailable");
      return org === live;
    };
    const purged: string[] = [];
    const purge = async (org: string) => {
      purged.push(org);
      return deleteWorkspace(appDb, org, {
        deleteObjects: async () => 0,
        deleteSearchDocuments: async () => {},
      });
    };

    const outcomes = async (apply: boolean) =>
      Object.fromEntries(
        (await backfillDeletedWorkspaces(appDb, { apply, orgExists, purge }))
          .filter((entry) =>
            [live, gone, orphaned, unknown].includes(entry.organizationId),
          )
          .map((entry) => [entry.organizationId, entry.outcome]),
      );

    // Dry run reports and changes nothing
    expect(await outcomes(false)).toEqual({
      [live]: "would_unmark",
      [gone]: "would_purge",
      [orphaned]: "gone_other_reason_skipped",
      [unknown]: "unknown_skipped",
    });
    expect(purged).toEqual([]);
    expect(await count("project", gone)).toBe(1);

    expect(await outcomes(true)).toEqual({
      [live]: "unmarked",
      [gone]: "purged",
      [orphaned]: "gone_other_reason_skipped",
      [unknown]: "unknown_skipped",
    });

    // Only the confirmed-gone workspace was deleted
    expect(purged).toEqual([gone]);
    expect(await count("project", gone)).toBe(0);
    expect(await count("settings", gone)).toBe(0);
    for (const kept of [live, orphaned, unknown])
      expect(await count("project", kept)).toBe(1);

    // The live one is no longer marked, so its projects are readable again
    const { rows } = await admin.query(
      `select deleted_at from settings where organization_id = $1`,
      [live],
    );
    expect(rows[0].deleted_at).toBeNull();
  });
});
