import { describe, expect, it } from "bun:test";

import { tierValue } from "./tier";

describe("tierValue", () => {
  it("reads a known string tier", () => {
    expect(tierValue("pro")).toBe("pro");
    expect(tierValue(" Team ")).toBe("team");
  });

  it("is free for an absent, unknown, numeric, or boolean value", () => {
    expect(tierValue(undefined)).toBe("free");
    expect(tierValue(null)).toBe("free");
    expect(tierValue("platinum")).toBe("free");
    expect(tierValue(2)).toBe("free");
    expect(tierValue(true)).toBe("free");
  });
});
