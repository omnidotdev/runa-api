/**
 * Product project grant table. A workspace member lets a first-party Omni
 * product (Halcyon) file tasks in one of the workspace's projects: the product
 * may create tasks in the chosen column and comment on the tasks it created,
 * nothing else. Revoking deletes the row. Hidden from auto-CRUD; managed only
 * through the product routes and the authorized settings plugin
 */

import { relations } from "drizzle-orm";
import { index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { generateDefaultDate, generateDefaultId } from "lib/db/util";
import { columns } from "./column.table";
import { projects } from "./project.table";

import type { InferInsertModel, InferSelectModel } from "drizzle-orm";

export const productProjectGrant = pgTable(
  "product_project_grant",
  {
    id: generateDefaultId(),
    /** Workspace (organization id) that owns the project, copied at grant time */
    organizationId: text().notNull(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Column the product's tasks land in; deleting it ends the grant */
    columnId: uuid()
      .notNull()
      .references(() => columns.id, { onDelete: "cascade" }),
    /** First-party product id (validated against the product registry) */
    product: text().notNull(),
    /** Identity-provider id of the member who granted access */
    grantedBy: text().notNull(),
    createdAt: generateDefaultDate(),
  },
  (table) => [
    unique("product_project_grant_project_product_unique").on(
      table.projectId,
      table.product,
    ),
    index("product_project_grant_organization_id_idx").on(table.organizationId),
    index("product_project_grant_column_id_idx").on(table.columnId),
  ],
);

export const productProjectGrantRelations = relations(
  productProjectGrant,
  ({ one }) => ({
    project: one(projects, {
      fields: [productProjectGrant.projectId],
      references: [projects.id],
    }),
    column: one(columns, {
      fields: [productProjectGrant.columnId],
      references: [columns.id],
    }),
  }),
);

export type InsertProductProjectGrant = InferInsertModel<
  typeof productProjectGrant
>;
export type SelectProductProjectGrant = InferSelectModel<
  typeof productProjectGrant
>;
