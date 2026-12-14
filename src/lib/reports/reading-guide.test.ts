import { describe, expect, it } from "vitest";

import { hasIdentifiedOwner, readingGuide } from "./reading-guide";

function groupingText(identifiedOwner: boolean): string {
  const item = readingGuide({ identifiedOwner }).find(
    (entry) => entry.title === "Como as notas são agrupadas",
  );
  return item?.text ?? "";
}

describe("readingGuide", () => {
  it("says every evaluator is anonymous in cycles since 14/12/2026", () => {
    const text = groupingText(false);
    expect(text).toContain("Todos os avaliadores são anônimos");
    expect(text).not.toContain("identificada");
  });

  it("keeps the identified-owner sentence for reports that carry that bucket", () => {
    const text = groupingText(true);
    expect(text).toContain("é identificada");
    expect(text).not.toContain("Todos os avaliadores são anônimos");
  });

  it("has the same items in both variants, differing only in that one", () => {
    const anonymous = readingGuide({ identifiedOwner: false });
    const identified = readingGuide({ identifiedOwner: true });
    expect(anonymous.map((item) => item.title)).toEqual(
      identified.map((item) => item.title),
    );
    const differing = anonymous.filter(
      (item, index) => item.text !== identified[index]?.text,
    );
    expect(differing.map((item) => item.title)).toEqual([
      "Como as notas são agrupadas",
    ]);
  });
});

describe("hasIdentifiedOwner", () => {
  it("is true only when the persisted buckets hold the feedback_owner one", () => {
    expect(hasIdentifiedOwner([{ slug: "peer" }, { slug: "feedback_owner" }])).toBe(
      true,
    );
    expect(hasIdentifiedOwner([{ slug: "peer" }, { slug: "general" }])).toBe(false);
    expect(hasIdentifiedOwner([])).toBe(false);
  });
});
