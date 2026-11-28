import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { generateDefaultDate, generateDefaultId } from "lib/db/util";
import { projects } from "./project.table";

import type { InferInsertModel, InferSelectModel } from "drizzle-orm";

/** Which project image an upload is for */
export const PROJECT_MEDIA_SLOTS = ["avatar", "background"] as const;

export type ProjectMediaSlot = (typeof PROJECT_MEDIA_SLOTS)[number];

/**
 * Project media table.
 *
 * One row per stored project image object (avatar or board background), so
 * those bytes count toward the workspace storage total alongside attachments.
 * Written by the upload routes, removed when the object is deleted: on
 * re-upload (an earlier, never-saved upload for the same slot), when an
 * `updateProject` patch stops referencing it, or with the project.
 */
export const projectMedia = pgTable(
  "project_media",
  {
    id: generateDefaultId(),
    // Owning project; cascade so the accounting disappears with the project
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // Denormalized for org-scoped storage accounting
    organizationId: text().notNull(),
    // "avatar" | "background"
    slot: text().notNull(),
    // Path within the bucket, used for serving and deletion
    storageKey: text().notNull(),
    fileSize: integer().notNull(),
    createdAt: generateDefaultDate(),
  },
  (table) => [
    uniqueIndex().on(table.storageKey),
    index().on(table.organizationId),
    index().on(table.projectId, table.slot),
    check(
      "project_media_slot_check",
      sql.raw(
        `slot in (${PROJECT_MEDIA_SLOTS.map((slot) => `'${slot}'`).join(", ")})`,
      ),
    ),
  ],
);

export const projectMediaRelations = relations(projectMedia, ({ one }) => ({
  project: one(projects, {
    fields: [projectMedia.projectId],
    references: [projects.id],
  }),
}));

export type InsertProjectMedia = InferInsertModel<typeof projectMedia>;
export type SelectProjectMedia = InferSelectModel<typeof projectMedia>;
