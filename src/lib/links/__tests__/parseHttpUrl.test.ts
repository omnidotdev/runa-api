import { describe, expect, it } from "bun:test";

import { parseHttpUrl } from "../unfurl";

describe("parseHttpUrl", () => {
  it("accepts http and https", () => {
    expect(parseHttpUrl("https://example.com/x")?.hostname).toBe("example.com");
    expect(parseHttpUrl("http://example.com")?.hostname).toBe("example.com");
  });

  it("rejects non-http schemes and junk", () => {
    expect(parseHttpUrl("ftp://example.com")).toBeNull();
    expect(parseHttpUrl("javascript:alert(1)")).toBeNull();
    expect(parseHttpUrl("file:///etc/passwd")).toBeNull();
    expect(parseHttpUrl("not a url")).toBeNull();
    expect(parseHttpUrl("")).toBeNull();
  });
});
