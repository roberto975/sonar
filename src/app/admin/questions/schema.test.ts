import { describe, expect, it } from "vitest";

import { CreateQuestionSchema } from "./schema";

const BASE = {
  text: "Comunica-se com clareza",
  sectionId: "00000000-0000-4000-8000-000000000001",
  supportsComment: "on",
};

describe("CreateQuestionSchema — description (M0039)", () => {
  it("keeps a trimmed interpretation", () => {
    const parsed = CreateQuestionSchema.parse({
      ...BASE,
      description: "  Considere o último semestre.  ",
    });
    expect(parsed.description).toBe("Considere o último semestre.");
  });

  it("stores no interpretation as null, whether empty, blank or absent", () => {
    for (const description of ["", "   ", null, undefined]) {
      expect(CreateQuestionSchema.parse({ ...BASE, description }).description).toBeNull();
    }
  });

  it("rejects more than 1000 characters", () => {
    const result = CreateQuestionSchema.safeParse({
      ...BASE,
      description: "x".repeat(1001),
    });
    expect(result.success).toBe(false);
  });
});
