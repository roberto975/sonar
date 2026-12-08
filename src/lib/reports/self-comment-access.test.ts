import { describe, expect, it } from "vitest";

import { selfCommentsVisible } from "./self-comment-access";

describe("selfCommentsVisible", () => {
  it("shows the comments to every reader once the cycle disclosed them", () => {
    expect(
      selfCommentsVisible({ disclosed: true, readerIsEvaluatee: false }),
    ).toBe(true);
    expect(
      selfCommentsVisible({ disclosed: true, readerIsEvaluatee: true }),
    ).toBe(true);
  });

  it("keeps a pre-M0038 cycle's self comments with the evaluatee only", () => {
    expect(
      selfCommentsVisible({ disclosed: false, readerIsEvaluatee: true }),
    ).toBe(true);
    expect(
      selfCommentsVisible({ disclosed: false, readerIsEvaluatee: false }),
    ).toBe(false);
  });
});
