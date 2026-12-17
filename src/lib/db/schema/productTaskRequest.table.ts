/**
 * Product task request table. A receipt for each task a first-party product
 * filed with an idempotency key: the same key under the same grant answers
 * with the task already filed, so a product retrying a call that timed out
 * after Runa saved the task never files it twice. Revoking the grant or
 * deleting the task deletes its receipts. Hidden from auto-CRUD; written
 * only by the product routes
 */

import { index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { generateDefaultDate, generateDefaultId } from "lib/db/util";
import { productProjectGrant } from "./productProjectGrant.table";
import { tasks } from "./task.table";

import type { InferInsertModel, InferSelectModel } from "drizzle-orm";

export const productTaskRequest = pgTable(
  "product_task_request",
  {
    id: generateDefaultId(),
    grantId: uuid()
      .notNull()
      .references(() => productProjectGrant.id, { onDelete: "cascade" }),
    /** Key the product sent in `Idempotency-Key`, unique per grant */
    idempotencyKey: text().notNull(),
    taskId: uuid()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    createdAt: generateDefaultDate(),
  },
  (table) => [
    unique("product_task_request_grant_key_unique").on(
      table.grantId,
      table.idempotencyKey,
    ),
    index("product_task_request_task_id_idx").on(table.taskId),
  ],
);

export type InsertProductTaskRequest = InferInsertModel<
  typeof productTaskRequest
>;
export type SelectProductTaskRequest = InferSelectModel<
  typeof productTaskRequest
>;
