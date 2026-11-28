/**
 * Storage accounting for project images (avatars and board backgrounds).
 *
 * Each stored object gets a `project_media` row so its bytes count toward the
 * workspace storage total. An upload the client never saves onto the project
 * is reclaimed by the next upload for the same slot, so repeated uploads can
 * neither grow storage without bound nor leave orphaned objects behind.
 */

import { and, eq, ne } from "drizzle-orm";

import { dbPool } from "lib/db/db";
import { projectMedia } from "lib/db/schema";
import { storage } from "lib/providers";

import type { ProjectMediaSlot } from "lib/db/schema";

/** A stored project image object */
export interface StoredProjectMedia {
  id: string;
  storageKey: string;
  fileSize: number;
}

/**
 * Stored objects for a project's image slot that the project does not
 * reference: earlier uploads that were never saved onto it. The referenced
 * object (if any) is excluded, since it is live until a patch replaces it
 */
export const unsavedProjectMedia = (
  projectId: string,
  slot: ProjectMediaSlot,
  referencedKey: string | null,
): Promise<StoredProjectMedia[]> =>
  dbPool
    .select({
      id: projectMedia.id,
      storageKey: projectMedia.storageKey,
      fileSize: projectMedia.fileSize,
    })
    .from(projectMedia)
    .where(
      and(
        eq(projectMedia.projectId, projectId),
        eq(projectMedia.slot, slot),
        referencedKey ? ne(projectMedia.storageKey, referencedKey) : undefined,
      ),
    );

/** Total bytes of the given stored objects */
export const totalBytes = (media: StoredProjectMedia[]): number =>
  media.reduce((sum, item) => sum + item.fileSize, 0);

/** Count a freshly stored project image toward the workspace storage total */
export const recordProjectMedia = async (values: {
  projectId: string;
  organizationId: string;
  slot: ProjectMediaSlot;
  storageKey: string;
  fileSize: number;
}): Promise<void> => {
  await dbPool.insert(projectMedia).values(values);
};

/**
 * Delete stored objects and their accounting rows. Best-effort and never
 * throws: an object that could not be deleted keeps its row (it is still
 * stored, so it stays counted) and is retried by the next upload
 */
export const discardProjectMedia = async (
  media: StoredProjectMedia[],
): Promise<void> => {
  for (const item of media) {
    try {
      await storage.delete(item.storageKey);
      await dbPool.delete(projectMedia).where(eq(projectMedia.id, item.id));
    } catch (error) {
      console.warn(
        `[Media] Failed to discard unsaved project image ${item.storageKey}:`,
        error,
      );
    }
  }
};

/** Best-effort delete of an object that was stored but could not be counted */
export const deleteStoredObject = async (storageKey: string): Promise<void> => {
  try {
    await storage.delete(storageKey);
  } catch (error) {
    console.warn(`[Media] Failed to delete uncounted ${storageKey}:`, error);
  }
};
