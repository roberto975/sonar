import { describe, expect, it } from "vitest";

import { checkComments } from "./comment-quality";
import {
  keyedComments,
  sectionCommentKey,
  sectionCommentModeFor,
  sectionCommentsProblem,
  toSectionCommentMode,
} from "./section-comments";

const SECTIONS = new Set(["s1", "s2"]);
const TEXT = "Costuma avisar dos atrasos com antecedência, o que ajuda o time.";

function problem(mode: "off" | "optional" | "required", comments: [string, string][]) {
  return sectionCommentsProblem({
    mode,
    sectionIds: SECTIONS,
    commentBySectionId: new Map(comments),
  });
}

describe("the cycle's setting", () => {
  it("reads the three stored values and treats anything else as off", () => {
    expect(toSectionCommentMode("off")).toBe("off");
    expect(toSectionCommentMode("optional")).toBe("optional");
    expect(toSectionCommentMode("required")).toBe("required");
    expect(toSectionCommentMode("sometimes")).toBe("off");
    expect(toSectionCommentMode(null)).toBe("off");
  });

  it("the wizard's toggle never turns the field off", () => {
    expect(sectionCommentModeFor(true)).toBe("required");
    expect(sectionCommentModeFor(false)).toBe("optional");
  });
});

describe("sectionCommentsProblem", () => {
  it("off: accepts none, refuses any written comment", () => {
    expect(problem("off", [])).toBeNull();
    expect(problem("off", [["s1", "   "]])).toBeNull();
    expect(problem("off", [["s1", TEXT]])).toMatch(/não tem comentário por seção/);
  });

  it("optional: accepts none, some or all", () => {
    expect(problem("optional", [])).toBeNull();
    expect(problem("optional", [["s1", TEXT]])).toBeNull();
    expect(problem("optional", [["s1", TEXT], ["s2", TEXT]])).toBeNull();
  });

  it("required: every section of the questionnaire needs one", () => {
    expect(problem("required", [["s1", TEXT], ["s2", TEXT]])).toBeNull();
    expect(problem("required", [["s1", TEXT]])).toMatch(/obrigatório/);
    expect(problem("required", [["s1", TEXT], ["s2", "  \n "]])).toMatch(
      /obrigatório/,
    );
    expect(problem("required", [])).toMatch(/obrigatório/);
  });

  it("refuses a comment on a section outside the questionnaire", () => {
    expect(problem("optional", [["s9", TEXT]])).toMatch(/não faz parte/);
    expect(problem("required", [["s1", TEXT], ["s2", TEXT], ["s9", TEXT]])).toMatch(
      /não faz parte/,
    );
  });
});

describe("keyedComments", () => {
  it("lists question and section comments under keys that cannot collide", () => {
    const keyed = keyedComments({
      answers: [
        { questionId: "q1", comment: "sobre a pergunta" },
        { questionId: "q2", comment: null },
      ],
      sectionComments: [{ sectionId: "s1", comment: "sobre a seção" }],
    });
    expect(keyed).toEqual([
      { key: "q1", text: "sobre a pergunta" },
      { key: "q2", text: "" },
      { key: "section:s1", text: "sobre a seção" },
    ]);
    expect(sectionCommentKey("s1")).toBe("section:s1");
  });

  it("lets the quality filter catch a section comment that repeats a question's", () => {
    const issues = checkComments(
      keyedComments({
        answers: [{ questionId: "q1", comment: TEXT }],
        sectionComments: [{ sectionId: "s1", comment: TEXT }],
      }),
    );
    expect(issues.get(sectionCommentKey("s1"))).toBe("duplicate");
    expect(issues.has("q1")).toBe(false);
  });

  it("applies the filter's own rules to a section comment", () => {
    const issues = checkComments(
      keyedComments({
        answers: [],
        sectionComments: [{ sectionId: "s1", comment: "ok" }],
      }),
    );
    expect(issues.has(sectionCommentKey("s1"))).toBe(true);
  });
});
