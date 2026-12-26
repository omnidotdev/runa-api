import { describe, expect, test } from "bun:test";

import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

import {
  deleteWorkspaceObjects,
  deleteWorkspaceSearchDocuments,
} from "./deleteWorkspace";

const ORG = "org_doomed";

/** An in-memory bucket answering the two commands a deletion sends */
const fakeBucket = (
  keys: string[],
  { failDelete = false, pageSize = 1000 } = {},
) => {
  const stored = new Set(keys);
  const sent: string[] = [];

  const client = {
    send: async (command: unknown) => {
      if (command instanceof ListObjectsV2Command) {
        sent.push("list");
        const prefix = command.input.Prefix ?? "";
        const matching = [...stored].filter((key) => key.startsWith(prefix));
        return {
          Contents: matching.slice(0, pageSize).map((Key) => ({ Key })),
          IsTruncated: matching.length > pageSize,
        };
      }
      if (command instanceof DeleteObjectsCommand) {
        sent.push("delete");
        const objects = command.input.Delete?.Objects ?? [];
        if (failDelete) {
          return { Errors: objects.map(({ Key }) => ({ Key, Code: "Busy" })) };
        }
        for (const { Key } of objects) if (Key) stored.delete(Key);
        return {};
      }
      throw new Error("unexpected command");
    },
  };

  return { client, stored, sent };
};

describe("deleteWorkspaceObjects", () => {
  test("deletes every object under the workspace's prefix and nothing else", async () => {
    const bucket = fakeBucket(
      [
        `runa/${ORG}/task-1/a.png`,
        `runa/${ORG}/task-1/thumb/a.webp`,
        `runa/${ORG}/avatars/b.png`,
        `runa/${ORG}/backgrounds/c.png`,
        // a workspace whose id starts with the doomed one's
        `runa/${ORG}_2/task-2/d.png`,
        "runa/other/task-3/e.png",
      ],
      { pageSize: 2 },
    );

    const deleted = await deleteWorkspaceObjects(ORG, bucket.client, "bucket");

    expect(deleted).toBe(4);
    expect([...bucket.stored].sort()).toEqual([
      `runa/${ORG}_2/task-2/d.png`,
      "runa/other/task-3/e.png",
    ]);
  });

  test("is idempotent: nothing left deletes nothing", async () => {
    const bucket = fakeBucket(["runa/other/task-3/e.png"]);

    expect(await deleteWorkspaceObjects(ORG, bucket.client, "bucket")).toBe(0);
    expect(bucket.sent).toEqual(["list"]);
  });

  test("throws when an object could not be deleted, so the delivery is retried", async () => {
    const bucket = fakeBucket([`runa/${ORG}/task-1/a.png`], {
      failDelete: true,
    });

    await expect(
      deleteWorkspaceObjects(ORG, bucket.client, "bucket"),
    ).rejects.toThrow();
  });

  test("does nothing without object storage", async () => {
    expect(await deleteWorkspaceObjects(ORG, null, "bucket")).toBe(0);
    expect(await deleteWorkspaceObjects(ORG, fakeBucket([]).client, "")).toBe(
      0,
    );
  });

  test("refuses an empty workspace id rather than list the whole bucket", async () => {
    await expect(
      deleteWorkspaceObjects("", fakeBucket([]).client, "bucket"),
    ).rejects.toThrow();
  });
});

describe("deleteWorkspaceSearchDocuments", () => {
  /** A search client whose deletion tasks finish with the given status */
  const fakeSearch = (status = "succeeded") => {
    const calls: [string, unknown][] = [];
    const waited: number[] = [];
    let uid = 0;
    const client = {
      index: (name: string) => ({
        deleteDocuments: async (query: { filter: string }) => {
          calls.push([name, query]);
          return { taskUid: ++uid };
        },
      }),
      waitForTask: async (taskUid: number) => {
        waited.push(taskUid);
        return { status };
      },
    };
    return { client, calls, waited };
  };

  test("deletes the workspace's documents from every index and waits for each", async () => {
    const { client, calls, waited } = fakeSearch();

    await deleteWorkspaceSearchDocuments(ORG, client);

    expect(calls).toHaveLength(3);
    for (const [, query] of calls) {
      expect(query).toEqual({ filter: `organization_id = "${ORG}"` });
    }
    expect(waited).toEqual([1, 2, 3]);
  });

  test("throws when a deletion task fails, so the purge is retried", async () => {
    const { client } = fakeSearch("failed");

    await expect(deleteWorkspaceSearchDocuments(ORG, client)).rejects.toThrow(
      "search documents not deleted",
    );
  });

  test("throws when search refuses the deletion", async () => {
    const client = {
      index: () => ({
        deleteDocuments: async (): Promise<{ taskUid: number }> => {
          throw new Error("unavailable");
        },
      }),
      waitForTask: async () => ({ status: "succeeded" }),
    };

    await expect(deleteWorkspaceSearchDocuments(ORG, client)).rejects.toThrow();
  });

  test("does nothing without search", async () => {
    await deleteWorkspaceSearchDocuments(ORG, null);
  });
});

describe("deleteWorkspaceSearchDocuments with a missing index", () => {
  test("counts a deletion task that failed with index_not_found as done", async () => {
    const client = {
      index: () => ({
        deleteDocuments: async () => ({ taskUid: 1 }),
      }),
      waitForTask: async () => ({
        status: "failed",
        error: { code: "index_not_found" },
      }),
    };

    await deleteWorkspaceSearchDocuments(ORG, client);
  });

  test("counts a refusal with index_not_found as done", async () => {
    const client = {
      index: () => ({
        deleteDocuments: async (): Promise<{ taskUid: number }> => {
          throw Object.assign(new Error("Index `runa_tasks` not found."), {
            code: "index_not_found",
          });
        },
      }),
      waitForTask: async () => ({ status: "succeeded" }),
    };

    await deleteWorkspaceSearchDocuments(ORG, client);
  });

  test("still fails on any other task error", async () => {
    const client = {
      index: () => ({
        deleteDocuments: async () => ({ taskUid: 1 }),
      }),
      waitForTask: async () => ({
        status: "failed",
        error: { code: "invalid_document_filter" },
      }),
    };

    await expect(deleteWorkspaceSearchDocuments(ORG, client)).rejects.toThrow();
  });
});
