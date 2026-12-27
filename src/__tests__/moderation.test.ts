import { describe, expect, it } from "bun:test";

import {
  CONTENT_REFUSED_CODE,
  CONTENT_REFUSED_MESSAGE,
  MODERATION_BLOCK_SCORE,
  parseModerationResponse,
  shouldBlock,
} from "lib/moderation";
import { imageRefusal } from "lib/moderation/image";

describe("parseModerationResponse", () => {
  it("maps the Say Less result shape (score, categories, matched terms)", () => {
    const result = parseModerationResponse({
      result: {
        flagged: true,
        score: 0.87,
        categories: ["toxicity", "profanity"],
        matched_terms: [
          { term: "slur", severity: "high", category: "hate_speech" },
        ],
      },
    });

    expect(result.flagged).toBe(true);
    expect(result.score).toBeCloseTo(0.87);
    expect(result.categories).toEqual(["toxicity", "profanity"]);
    expect(result.matchedTerms).toEqual(["slur"]);
  });

  it("defaults every field for an empty or malformed payload", () => {
    expect(parseModerationResponse(null)).toEqual({
      flagged: false,
      score: 0,
      categories: [],
      matchedTerms: [],
    });
  });
});

describe("shouldBlock", () => {
  const base = { flagged: true, score: 0, categories: [], matchedTerms: [] };

  it("does not block a benign mid-band ML flag (the D-U-N-S false positive)", () => {
    // Say Less flags at 0.5 and scored "D-U-N-S" at ~0.70, a false positive
    expect(
      shouldBlock({ ...base, score: 0.703, categories: ["toxicity"] }),
    ).toBe(false);
  });

  it("blocks any explicit wordlist match regardless of score", () => {
    expect(shouldBlock({ ...base, score: 0.2, matchedTerms: ["slur"] })).toBe(
      true,
    );
  });

  it("blocks a high-confidence ML-only flag", () => {
    expect(shouldBlock({ ...base, score: MODERATION_BLOCK_SCORE })).toBe(true);
    expect(shouldBlock({ ...base, score: 0.99 })).toBe(true);
  });

  it("does not block clean content", () => {
    expect(shouldBlock({ ...base, flagged: false, score: 0.01 })).toBe(false);
  });
});

describe("content refusal", () => {
  it("uses the fleet code and message", () => {
    expect(CONTENT_REFUSED_CODE).toBe("CONTENT_REFUSED");
    expect(CONTENT_REFUSED_MESSAGE).toBe(
      "This text didn't pass Omni's content check. Try different wording. If you think this is a mistake, contact support@omni.dev.",
    );
  });
});

describe("imageRefusal", () => {
  it("refuses a blocked image with the shared code and message", () => {
    expect(imageRefusal({ verdict: "block" })).toEqual({
      ok: false,
      status: 422,
      code: "content_refused",
      error:
        "This image didn't pass Omni's content check. Try a different image. If you think this is a mistake, contact support@omni.dev.",
    });
  });

  it("never names a category, score or case id", () => {
    const refusal = imageRefusal({
      verdict: "block",
      categories: [{ category: "nudity", score: 0.99 }],
      caseId: "case_123",
    });

    expect(refusal?.error).not.toMatch(/nudity|0\.99|case_123|See Less/);
  });

  it("allows images that are not blocked", () => {
    expect(imageRefusal({ verdict: "allow" })).toBeNull();
    expect(imageRefusal({ verdict: "review" })).toBeNull();
  });
});
