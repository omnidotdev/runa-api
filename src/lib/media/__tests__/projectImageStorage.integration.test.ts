/**
 * Integration test for project image (avatar and board background) storage
 * accounting against a real Postgres (requires DATABASE_URL).
 *
 * Regression: the avatar and background upload routes stored bytes without
 * writing them anywhere the workspace storage total sums, so they never
 * counted toward the storage limit, and an upload that was never saved onto
 * the project stayed in storage forever. Repeated uploads therefore grew
 * storage without bound. Object storage, moderation, and plan limits are
 * stubbed; the database is real
 */

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";

import { eq } from "drizzle-orm";
import sharp from "sharp";

const realProviders = await import("lib/providers");

/** In-memory bucket: key -> size */
const bucket = new Map<string, number>();
let failNextDelete = false;

mock.module("lib/providers", () => ({
  ...realProviders,
  storage: {
    upload: async ({ key, body }: { key: string; body: Buffer }) => {
      bucket.set(key, body.byteLength);
      return { key };
    },
    delete: async (key: string) => {
      if (failNextDelete) {
        failNextDelete = false;
        throw new Error("storage unavailable");
      }
      bucket.delete(key);
    },
  },
}));

// keep the real refusal helper: the upload routes import it alongside the
// stubbed check
const actualImageModeration = await import("lib/moderation/image");
mock.module("lib/moderation/image", () => ({
  ...actualImageModeration,
  moderateImage: async () => ({ verdict: "allow" }),
}));

/** The workspace storage cap the stubbed plan enforces, in bytes */
let storageLimit = Number.POSITIVE_INFINITY;

mock.module("lib/entitlements", () => ({
  isWithinLimit: async (_entity: unknown, key: string, count: number) =>
    key === "max_storage_bytes" ? count <= storageLimit : true,
}));

const { dbPool } = await import("lib/db/db");
const { projectColumns, projectMedia, projects } = await import(
  "lib/db/schema"
);
const { default: projectAvatarRoutes } = await import(
  "lib/media/projectAvatar.route"
);
const { default: projectBackgroundRoutes } = await import(
  "lib/media/projectBackground.route"
);
const { getOrganizationStorageBytes } = await import("lib/media/storageUsage");
const { cleanupAllProjectMedia, cleanupDereferencedMedia } = await import(
  "lib/media/cleanupProjectMedia"
);

const ORG = "org-project-image-storage-test";

let projectId: string;
let png: Buffer;

const upload = async (
  slot: "avatar" | "background",
  bytes: Buffer = png,
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(bytes)], { type: "image/png" }),
    "image.png",
  );
  form.append("projectId", projectId);

  const routes =
    slot === "avatar" ? projectAvatarRoutes : projectBackgroundRoutes;
  const res = await routes.handle(
    new Request(`http://test/api/projects/${slot}`, {
      method: "POST",
      body: form,
    }),
  );

  return { status: res.status, body: (await res.json()) as never };
};

const storedRows = () =>
  dbPool
    .select({
      slot: projectMedia.slot,
      storageKey: projectMedia.storageKey,
      fileSize: projectMedia.fileSize,
    })
    .from(projectMedia)
    .where(eq(projectMedia.projectId, projectId));

const cleanup = async () => {
  await dbPool.delete(projects).where(eq(projects.organizationId, ORG));
  await dbPool
    .delete(projectColumns)
    .where(eq(projectColumns.organizationId, ORG));
};

beforeAll(async () => {
  await cleanup();

  png = await sharp({
    create: { width: 32, height: 24, channels: 3, background: "#336699" },
  })
    .png()
    .toBuffer();

  const [pc] = await dbPool
    .insert(projectColumns)
    .values({ title: "Todo", organizationId: ORG, index: "a0" })
    .returning({ id: projectColumns.id });
  const [project] = await dbPool
    .insert(projects)
    .values({
      name: "Images",
      slug: `images-${Math.random().toString(36).slice(2)}`,
      organizationId: ORG,
      projectColumnId: pc!.id,
      columnIndex: "a0",
    })
    .returning({ id: projects.id });
  projectId = project!.id;
});

beforeEach(async () => {
  storageLimit = Number.POSITIVE_INFINITY;
  failNextDelete = false;
  await dbPool
    .delete(projectMedia)
    .where(eq(projectMedia.projectId, projectId));
  await dbPool
    .update(projects)
    .set({ image: null, background: null })
    .where(eq(projects.id, projectId));
});

afterAll(cleanup);

describe("project image storage accounting", () => {
  test("an avatar upload counts toward workspace storage", async () => {
    const { status, body } = await upload("avatar");
    expect(status).toBe(201);

    const rows = await storedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ slot: "avatar", fileSize: png.byteLength });
    expect(String(body.url)).toContain(encodeURIComponent(rows[0]!.storageKey));
    expect(await getOrganizationStorageBytes(ORG)).toBe(png.byteLength);
  });

  test("a background upload counts toward workspace storage", async () => {
    const { status, body } = await upload("background");
    expect(status).toBe(201);

    const rows = await storedRows();
    expect(rows).toEqual([
      {
        slot: "background",
        storageKey: String(body.assetId),
        fileSize: png.byteLength,
      },
    ]);
    expect(await getOrganizationStorageBytes(ORG)).toBe(png.byteLength);
  });

  test("a re-upload replaces an earlier upload that was never saved", async () => {
    const first = await upload("avatar");
    const firstKey = (await storedRows())[0]!.storageKey;
    expect(first.status).toBe(201);

    const second = await upload("avatar");
    expect(second.status).toBe(201);

    const rows = await storedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.storageKey).not.toBe(firstKey);
    expect(bucket.has(firstKey)).toBe(false);
    expect(await getOrganizationStorageBytes(ORG)).toBe(png.byteLength);
  });

  test("a re-upload keeps the image the project still shows", async () => {
    await upload("avatar");
    const [saved] = await storedRows();
    // The client saved this upload onto the project
    await dbPool
      .update(projects)
      .set({
        image: `https://api.test/api/attachments/file/${encodeURIComponent(saved!.storageKey)}`,
      })
      .where(eq(projects.id, projectId));

    await upload("avatar");

    const keys = (await storedRows()).map((row) => row.storageKey);
    expect(keys).toHaveLength(2);
    expect(keys).toContain(saved!.storageKey);
    expect(bucket.has(saved!.storageKey)).toBe(true);
  });

  test("an upload past the storage limit is refused and stores nothing", async () => {
    storageLimit = png.byteLength - 1;

    const { status } = await upload("avatar");

    expect(status).toBe(413);
    expect(await storedRows()).toEqual([]);
  });

  test("the unsaved upload being replaced does not count against its replacement", async () => {
    await upload("avatar");
    // Room for exactly one image: replacing the unsaved one must still fit
    storageLimit = png.byteLength;

    const { status } = await upload("avatar");

    expect(status).toBe(201);
    expect(await storedRows()).toHaveLength(1);
  });

  test("an unsaved upload whose object cannot be deleted stays counted", async () => {
    await upload("avatar");
    const [stuck] = await storedRows();
    failNextDelete = true;

    await upload("avatar");

    const keys = (await storedRows()).map((row) => row.storageKey);
    expect(keys).toContain(stuck!.storageKey);
    expect(bucket.has(stuck!.storageKey)).toBe(true);
    expect(await getOrganizationStorageBytes(ORG)).toBe(2 * png.byteLength);
  });

  test("replacing a saved image frees its storage", async () => {
    await upload("avatar");
    const [saved] = await storedRows();
    const image = `https://api.test/api/attachments/file/${encodeURIComponent(saved!.storageKey)}`;

    await cleanupDereferencedMedia({ image }, { image: null });

    expect(await storedRows()).toEqual([]);
    expect(bucket.has(saved!.storageKey)).toBe(false);
    expect(await getOrganizationStorageBytes(ORG)).toBe(0);
  });

  test("deleting a project frees every image stored for it, saved or not", async () => {
    await upload("avatar");
    await upload("background");
    const keys = (await storedRows()).map((row) => row.storageKey);
    expect(keys).toHaveLength(2);

    await cleanupAllProjectMedia({ storedKeys: keys });

    for (const key of keys) expect(bucket.has(key)).toBe(false);
    expect(await storedRows()).toEqual([]);
  });
});
