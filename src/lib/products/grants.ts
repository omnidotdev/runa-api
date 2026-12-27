/**
 * Product project grants: a workspace member lets a first-party product
 * (Halcyon) file tasks in one project of the workspace. The grant is the
 * product's only access: it may create tasks in the granted column and
 * comment on the tasks it created there, authored by its Gatekeeper service
 * user. Creating a grant needs the member's own `member` relation on the
 * project, checked through Warden, so a product can only be connected to a
 * project the relaying member can already add tasks to. On the product's two
 * writes the grant check stands in for Warden (the service user is never a
 * member of the workspace)
 */

import { upsertActiveUser } from "@omnidotdev/providers/deleted-identity";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";

import { isUuid } from "lib/accountExport/accountExportAuth";
import {
  columns,
  posts,
  productProjectGrant,
  productTaskRequest,
  projects,
  tasks,
  users,
} from "lib/db/schema";
import { buildResourceEvent } from "lib/events/resourceEvent";
import { plainTextToHtml } from "lib/products/text";

import type { dbPool } from "lib/db/db";
import type { SelectUser } from "lib/db/schema";
import type { FirstPartyProduct } from "lib/products/registry";

export interface ProductGrantDeps {
  db: typeof dbPool;
  /** Warden check: whether a member holds a relation on a project */
  hasProjectRelation: (
    memberId: string,
    projectId: string,
    relation: "member" | "admin",
  ) => Promise<boolean>;
  /** Whether a workspace may hold one more task than `currentTotal` */
  withinTaskLimit: (
    organizationId: string,
    currentTotal: number,
  ) => Promise<boolean>;
  /** Publish a domain event (Vortex, audit log, workspace webhooks) */
  emit: (event: ReturnType<typeof buildResourceEvent>) => Promise<unknown>;
  /** Add a created task to search */
  indexTask: (
    task: typeof tasks.$inferSelect,
    organizationId: string,
  ) => Promise<void>;
  /** Add a created comment to search */
  indexComment: (
    post: typeof posts.$inferSelect,
    organizationId: string,
  ) => Promise<void>;
}

/** A failure the routes map to a status; never carries internal detail */
export type GrantFailure = "not_found" | "forbidden" | "limit_reached";

type Result<T> = { ok: true; value: T } | { ok: false; error: GrantFailure };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: GrantFailure): Result<T> => ({ ok: false, error });

/** Limits on what a product may write, in characters */
export const PRODUCT_TEXT_LIMITS = {
  title: 300,
  description: 20_000,
  comment: 10_000,
} as const;

/**
 * An idempotency key a product may send when filing a task: 8 to 128
 * letters, digits, dashes or underscores (a UUID fits)
 */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,128}$/;

export const isIdempotencyKey = (value: string): boolean =>
  IDEMPOTENCY_KEY.test(value);

/** Thrown inside the filing transaction when another request won its key */
class IdempotencyKeyTaken extends Error {}

export const createProductGrantService = (deps: ProductGrantDeps) => {
  const { db } = deps;

  /**
   * The product's service user row, created on first use (by Gatekeeper sub).
   * Null when its Gatekeeper account was deleted
   */
  const ensureServiceUser = (
    product: FirstPartyProduct,
  ): Promise<SelectUser | null> => {
    const { identityProviderId, name, email } = product.serviceUser;
    return upsertActiveUser(db, identityProviderId, async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ identityProviderId, name, email })
        .onConflictDoUpdate({
          target: users.identityProviderId,
          set: { name, email, updatedAt: new Date().toISOString() },
        })
        .returning();
      if (!user) throw new Error("service user upsert returned no row");
      return user;
    });
  };

  const findGrant = async (product: FirstPartyProduct, grantId: string) => {
    if (!isUuid(grantId)) return null;
    const [grant] = await db
      .select()
      .from(productProjectGrant)
      .where(
        and(
          eq(productProjectGrant.id, grantId),
          eq(productProjectGrant.product, product.id),
        ),
      );
    return grant ?? null;
  };

  /** The task already filed under a grant with this key, if any */
  const findRequestedTask = async (grantId: string, idempotencyKey: string) => {
    const [task] = await db
      .select({
        id: tasks.id,
        number: tasks.number,
        projectId: tasks.projectId,
      })
      .from(productTaskRequest)
      .innerJoin(tasks, eq(tasks.id, productTaskRequest.taskId))
      .where(
        and(
          eq(productTaskRequest.grantId, grantId),
          eq(productTaskRequest.idempotencyKey, idempotencyKey),
        ),
      );
    return task ?? null;
  };

  return {
    /**
     * Projects of a workspace the member may connect: those they hold
     * `member` on, each with its columns (board order) and this product's
     * grant on it, if any
     */
    async productProjects(input: {
      product: FirstPartyProduct;
      memberId: string;
      organizationId: string;
    }) {
      const workspaceProjects = await db
        .select({ id: projects.id, name: projects.name, slug: projects.slug })
        .from(projects)
        .where(eq(projects.organizationId, input.organizationId))
        .orderBy(asc(projects.name));

      const allowed = (
        await Promise.all(
          workspaceProjects.map(async (project) =>
            (await deps.hasProjectRelation(
              input.memberId,
              project.id,
              "member",
            ))
              ? project
              : null,
          ),
        )
      ).filter((project) => project !== null);

      return Promise.all(
        allowed.map(async (project) => {
          const [projectColumns, [grant]] = await Promise.all([
            db
              .select({ id: columns.id, title: columns.title })
              .from(columns)
              .where(eq(columns.projectId, project.id))
              .orderBy(asc(columns.index)),
            db
              .select({
                id: productProjectGrant.id,
                columnId: productProjectGrant.columnId,
              })
              .from(productProjectGrant)
              .where(
                and(
                  eq(productProjectGrant.projectId, project.id),
                  eq(productProjectGrant.product, input.product.id),
                ),
              ),
          ]);
          return { ...project, columns: projectColumns, grant: grant ?? null };
        }),
      );
    },

    /**
     * Grant the product a project, filing into `columnId`. The project must
     * belong to the workspace the product is acting for, the column to the
     * project, and the member must hold `member` on the project. Granting
     * again is idempotent: the same grant is returned, filing into the column
     * chosen last
     */
    async grantProjectToProduct(input: {
      product: FirstPartyProduct;
      memberId: string;
      organizationId: string;
      projectId: string;
      columnId: string;
    }): Promise<
      Result<{
        id: string;
        organizationId: string;
        projectId: string;
        projectName: string;
        columnId: string;
      }>
    > {
      if (!isUuid(input.projectId) || !isUuid(input.columnId)) {
        return fail("not_found");
      }

      const [project] = await db
        .select({
          id: projects.id,
          name: projects.name,
          organizationId: projects.organizationId,
        })
        .from(projects)
        .where(eq(projects.id, input.projectId));
      // a project of another workspace is indistinguishable from none
      if (!project || project.organizationId !== input.organizationId) {
        return fail("not_found");
      }

      if (
        !(await deps.hasProjectRelation(input.memberId, project.id, "member"))
      ) {
        return fail("forbidden");
      }

      const [column] = await db
        .select({ projectId: columns.projectId })
        .from(columns)
        .where(eq(columns.id, input.columnId));
      if (column?.projectId !== project.id) return fail("not_found");

      const [grant] = await db
        .insert(productProjectGrant)
        .values({
          organizationId: project.organizationId,
          projectId: project.id,
          columnId: input.columnId,
          product: input.product.id,
          grantedBy: input.memberId,
        })
        .onConflictDoUpdate({
          target: [productProjectGrant.projectId, productProjectGrant.product],
          set: { columnId: input.columnId, grantedBy: input.memberId },
        })
        .returning();
      if (!grant) throw new Error("grant upsert returned no row");

      return ok({
        id: grant.id,
        organizationId: grant.organizationId,
        projectId: grant.projectId,
        projectName: project.name,
        columnId: grant.columnId,
      });
    },

    /** Revoke one of the product's own grants. False when there was none */
    async revokeProductProjectGrant(input: {
      product: FirstPartyProduct;
      grantId: string;
    }): Promise<boolean> {
      if (!isUuid(input.grantId)) return false;
      const deleted = await db
        .delete(productProjectGrant)
        .where(
          and(
            eq(productProjectGrant.id, input.grantId),
            eq(productProjectGrant.product, input.product.id),
          ),
        )
        .returning({ id: productProjectGrant.id });
      return deleted.length > 0;
    },

    /**
     * File a task in the granted project's column, authored by the product's
     * service user, at the end of the column. Plain text in, escaped HTML
     * stored (the editor's format), so product text never injects markup.
     * With an idempotency key (validated by the route), a key already used
     * under the grant answers with the task filed then, and files nothing:
     * a product retrying a call that timed out after the task was saved
     * never files it twice. Two requests racing on one key file one task,
     * held by the receipt's unique constraint
     */
    async createTaskForProduct(input: {
      product: FirstPartyProduct;
      grantId: string;
      title: string;
      description: string;
      idempotencyKey?: string;
    }): Promise<
      Result<{ id: string; number: number | null; projectId: string }>
    > {
      const grant = await findGrant(input.product, input.grantId);
      if (!grant) return fail("not_found");

      const { idempotencyKey } = input;
      if (idempotencyKey) {
        const filed = await findRequestedTask(grant.id, idempotencyKey);
        if (filed) return ok(filed);
      }

      const [{ total } = { total: 0 }] = await db
        .select({ total: count() })
        .from(tasks)
        .innerJoin(projects, eq(tasks.projectId, projects.id))
        .where(eq(projects.organizationId, grant.organizationId));
      if (!(await deps.withinTaskLimit(grant.organizationId, total))) {
        return fail("limit_reached");
      }

      const author = await ensureServiceUser(input.product);
      if (!author) return fail("forbidden");

      const [last] = await db
        .select({ columnIndex: tasks.columnIndex })
        .from(tasks)
        .where(eq(tasks.columnId, grant.columnId))
        .orderBy(desc(tasks.columnIndex))
        .limit(1);

      let task: typeof tasks.$inferSelect;
      try {
        task = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(tasks)
            .values({
              content: plainTextToHtml(input.title),
              description: plainTextToHtml(input.description),
              projectId: grant.projectId,
              columnId: grant.columnId,
              columnIndex: generateKeyBetween(last?.columnIndex ?? null, null),
              authorId: author.id,
            })
            .returning();
          if (!created) throw new Error("task insert returned no row");

          if (idempotencyKey) {
            // A request racing on the same key waits here for the other to
            // commit, then finds the key taken and rolls its own task back
            const [receipt] = await tx
              .insert(productTaskRequest)
              .values({ grantId: grant.id, idempotencyKey, taskId: created.id })
              .onConflictDoNothing({
                target: [
                  productTaskRequest.grantId,
                  productTaskRequest.idempotencyKey,
                ],
              })
              .returning({ id: productTaskRequest.id });
            if (!receipt) throw new IdempotencyKeyTaken();
          }

          return created;
        });
      } catch (err) {
        if (!(err instanceof IdempotencyKeyTaken) || !idempotencyKey) throw err;
        const filed = await findRequestedTask(grant.id, idempotencyKey);
        if (!filed) throw new Error("idempotency receipt has no task");
        return ok(filed);
      }

      // side effects never fail the write (the same contract as the GraphQL
      // mutations' post-commit plugins)
      await Promise.allSettled([
        deps.emit(
          buildResourceEvent(
            {
              entity: "task",
              action: "created",
              nameColumn: "number",
              orgVia: "project",
            },
            task.id,
            { ...task, project: { organizationId: grant.organizationId } },
            author,
          ),
        ),
        deps.indexTask(task, grant.organizationId),
      ]).then((results) => {
        for (const result of results) {
          if (result.status === "rejected") {
            console.error("[products] task side effect failed:", result.reason);
          }
        }
      });

      return ok({
        id: task.id,
        number: task.number,
        projectId: task.projectId,
      });
    },

    /**
     * Comment on a task the product filed, while its project is still
     * granted. Any other task (someone else's, or in a project no longer
     * granted) is not found
     */
    async commentOnProductTask(input: {
      product: FirstPartyProduct;
      taskId: string;
      body: string;
    }): Promise<Result<{ id: string; taskId: string }>> {
      if (!isUuid(input.taskId)) return fail("not_found");

      const [author] = await db
        .select()
        .from(users)
        .where(
          eq(
            users.identityProviderId,
            input.product.serviceUser.identityProviderId,
          ),
        );
      if (!author) return fail("not_found");

      const [row] = await db
        .select({
          task: tasks,
          organizationId: productProjectGrant.organizationId,
        })
        .from(tasks)
        .innerJoin(
          productProjectGrant,
          and(
            eq(productProjectGrant.projectId, tasks.projectId),
            eq(productProjectGrant.product, input.product.id),
          ),
        )
        .where(and(eq(tasks.id, input.taskId), eq(tasks.authorId, author.id)));
      if (!row) return fail("not_found");

      const [post] = await db
        .insert(posts)
        .values({
          description: plainTextToHtml(input.body),
          taskId: row.task.id,
          authorId: author.id,
        })
        .returning();
      if (!post) throw new Error("comment insert returned no row");

      await Promise.allSettled([
        deps.emit(
          buildResourceEvent(
            {
              entity: "post",
              action: "created",
              nameColumn: null,
              orgVia: "task",
            },
            row.task.id,
            {
              ...post,
              task: { project: { organizationId: row.organizationId } },
            },
            author,
          ),
        ),
        deps.indexComment(post, row.organizationId),
      ]).then((results) => {
        for (const result of results) {
          if (result.status === "rejected") {
            console.error(
              "[products] comment side effect failed:",
              result.reason,
            );
          }
        }
      });

      return ok({ id: post.id, taskId: row.task.id });
    },
  };
};

export type ProductGrantService = ReturnType<typeof createProductGrantService>;
