import { describe, expect, it } from "vitest";

import { introDeclaration } from "./intro";

describe("introDeclaration", () => {
  it("uses the board's sentence when the cycle has a purpose", () => {
    expect(introDeclaration(true)).toBe(
      "Declaro que li e entendi o período avaliado e o propósito desta avaliação.",
    );
  });

  it("does not mention a purpose the screen does not show", () => {
    const declaration = introDeclaration(false);
    expect(declaration).toBe(
      "Declaro que li e entendi o período avaliado desta avaliação.",
    );
    expect(declaration).not.toContain("propósito");
  });
});
