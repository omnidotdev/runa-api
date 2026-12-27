import { describe, expect, it } from "bun:test";

import { buildAssocChange } from "../assocChanges";

describe("buildAssocChange", () => {
  it("labels assigning and unassigning a user by name", () => {
    expect(buildAssocChange("assignee", "created", "Alice")).toEqual([
      { field: "assignees", label: "assigned Alice" },
    ]);
    expect(buildAssocChange("assignee", "deleted", "Alice")).toEqual([
      { field: "assignees", label: "unassigned Alice" },
    ]);
  });

  it("carries the assignee's Gatekeeper id when known, so the audit log can clear it", () => {
    const gatekeeperId = "55555555-5555-4555-8555-555555555555";
    expect(
      buildAssocChange("assignee", "created", "Alice", gatekeeperId),
    ).toEqual([
      { field: "assignees", label: "assigned Alice", id: gatekeeperId },
    ]);
    expect(
      buildAssocChange("assignee", "deleted", "Alice", gatekeeperId),
    ).toEqual([
      { field: "assignees", label: "unassigned Alice", id: gatekeeperId },
    ]);
    expect(buildAssocChange("assignee", "created", "Alice", null)).toEqual([
      { field: "assignees", label: "assigned Alice" },
    ]);
  });

  it("labels adding and removing a label by name", () => {
    expect(buildAssocChange("task_label", "created", "Bug")).toEqual([
      { field: "labels", label: "added the Bug label" },
    ]);
    expect(buildAssocChange("task_label", "deleted", "Bug")).toEqual([
      { field: "labels", label: "removed the Bug label" },
    ]);
  });

  it("returns no change when the name is unknown, so the feed uses a generic verb", () => {
    expect(buildAssocChange("assignee", "created", null)).toEqual([]);
    expect(buildAssocChange("task_label", "deleted", null)).toEqual([]);
  });
});
