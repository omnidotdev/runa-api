/**
 * Best-effort deletion of object-storage media dereferenced by a project
 * update. Kept as a module-level function (not an inline plan dependency) so
 * the storage provider instance stays out of the exported executable schema.
 */

import { inArray } from "drizzle-orm";

import { dbPool } from "lib/db/db";
import { projectMedia } from "lib/db/schema";
import { storage } from "lib/providers";
import {
  allProjectMediaKeys,
  dereferencedProjectMediaKeys,
} from "./projectMediaKeys";

import type { ProjectMediaSnapshot } from "./projectMediaKeys";

/**
 * Best-effort delete of every given storage key, then of the storage
 * accounting rows for the objects that are gone (an object that could not be
 * deleted stays counted, since it is still stored). Never throws.
 */
const deleteKeys = async (keys: string[]): Promise<void> => {
  const deleted: string[] = [];

  for (const key of keys) {
    try {
      await storage.delete(key);
      deleted.push(key);
    } catch (error) {
      console.warn(`[Media] Failed to delete orphaned ${key}:`, error);
    }
  }

  if (!deleted.length) return;

  try {
    await dbPool
      .delete(projectMedia)
      .where(inArray(projectMedia.storageKey, deleted));
  } catch (error) {
    console.warn("[Media] Failed to release project media accounting:", error);
  }
};

/** Delete every object-storage key the update no longer references. */
export const cleanupDereferencedMedia = (
  old: ProjectMediaSnapshot | null | undefined,
  patch: Record<string, unknown> | null | undefined,
): Promise<void> => deleteKeys(dereferencedProjectMediaKeys(old, patch));

/** Delete every object-storage key a (now-deleted) project referenced. */
export const cleanupAllProjectMedia = (
  old: ProjectMediaSnapshot | null | undefined,
): Promise<void> => deleteKeys(allProjectMediaKeys(old));
