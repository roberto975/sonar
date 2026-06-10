import { describe, expect, it } from "vitest";

import {
  classifyPerceptionGap,
  PERCEPTION_GAP_THRESHOLD,
} from "./perception-gap";

/**
 * Pins the client decision of 2026-06-10: ±10 points on the 0–100 final-score
 * scale, inclusive bounds. The worked example is Roberto's: self = 70 →
 * evaluators 77 is aligned, above 80 under-rates, below 60 over-rates.
 */

describe("classifyPerceptionGap", () => {
  it("threshold is the agreed 10 points", () => {
    expect(PERCEPTION_GAP_THRESHOLD).toBe(10);
  });

  it("matches the worked example (self 70)", () => {
    expect(classifyPerceptionGap({ evaluators: 77, self: 70 })?.verdict).toBe(
      "aligned",
    );
    expect(classifyPerceptionGap({ evaluators: 81, self: 70 })?.verdict).toBe(
      "under-rater",
    );
    expect(classifyPerceptionGap({ evaluators: 59, self: 70 })?.verdict).toBe(
      "over-rater",
    );
  });

  it("bounds are inclusive — exactly ±10 is still aligned", () => {
    expect(classifyPerceptionGap({ evaluators: 80, self: 70 })?.verdict).toBe(
      "aligned",
    );
    expect(classifyPerceptionGap({ evaluators: 60, self: 70 })?.verdict).toBe(
      "aligned",
    );
  });

  it("reports the signed delta (evaluators − self)", () => {
    expect(classifyPerceptionGap({ evaluators: 85, self: 70 })?.delta).toBe(15);
    expect(classifyPerceptionGap({ evaluators: 55, self: 70 })?.delta).toBe(-15);
  });

  it("no self score → no-self verdict, null delta (cycle without self OR self never submitted)", () => {
    expect(classifyPerceptionGap({ evaluators: 70, self: null })).toEqual({
      verdict: "no-self",
      delta: null,
    });
  });

  it("no evaluators score → null (no headline to label)", () => {
    expect(classifyPerceptionGap({ evaluators: null, self: 70 })).toBeNull();
    expect(classifyPerceptionGap({ evaluators: null, self: null })).toBeNull();
  });

  it("identical scores are aligned with delta 0", () => {
    expect(classifyPerceptionGap({ evaluators: 70, self: 70 })).toEqual({
      verdict: "aligned",
      delta: 0,
    });
  });
});
