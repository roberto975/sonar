import { describe, expect, it } from "vitest";

import {
  aggregateReport,
  type AggregationInput,
  type AggregationResponse,
  type BucketMeta,
  type ReportQuestion,
  type ReportSection,
} from "./aggregate";

/**
 * Report-aggregation tests. The behaviours pinned here are the three privacy
 * invariants from the module header — (1) self never enters any overall mean,
 * it is a separate series; (2) grouping is read from the stored slug, never
 * recomputed; (3) the self comment only for readers allowed to see it — plus
 * the reliability flag (docs/LIMITS.md §2), the radar shape the screen
 * renders, and the rule that nothing unrendered is in the result.
 */

const SECTION_A: ReportSection = { id: "sa", name: "Comportamental", position: 1 };
const SECTION_B: ReportSection = { id: "sb", name: "Técnica", position: 2 };

const Q1: ReportQuestion = {
  id: "q1",
  sectionId: "sa",
  text: "Q1",
  description: "Considere o último semestre.",
  position: 1,
};
const Q2: ReportQuestion = { id: "q2", sectionId: "sa", text: "Q2", description: null, position: 2 };
const Q3: ReportQuestion = { id: "q3", sectionId: "sb", text: "Q3", description: null, position: 1 };

const PEER: BucketMeta = { slug: "peer", label: "Pares", position: 20 };
const LEADER: BucketMeta = { slug: "leader", label: "Líderes", position: 30 };

function r(
  snapshotQuestionId: string,
  evaluatorRole: string,
  score: number,
  comment: string | null = null,
): AggregationResponse {
  return { snapshotQuestionId, evaluatorRole, score, comment };
}

function baseInput(overrides: Partial<AggregationInput> = {}): AggregationInput {
  return {
    sections: [SECTION_A, SECTION_B],
    questions: [Q1, Q2, Q3],
    buckets: [PEER, LEADER],
    nonSelfRespondentCount: 3,
    includeSelfComments: true,
    sectionComments: [],
    responses: [
      r("q1", "peer", 4, "good"),
      r("q1", "peer", 2),
      r("q1", "leader", 5, null),
      r("q1", "self", 3, "myself"),
      r("q2", "peer", 3),
      r("q2", "leader", 1),
      r("q2", "self", 4),
      r("q3", "peer", 5),
      r("q3", "self", 2),
    ],
    ...overrides,
  };
}

describe("aggregateReport — self stays out of the overall", () => {
  it("computes section overall over non-self only and exposes self separately", () => {
    const { sections } = aggregateReport(baseInput());
    const a = sections.find((s) => s.sectionId === "sa")!;
    // Non-self scores in section A: [4,2,5,3,1] → mean 3 over 5 responses.
    expect(a.overall).toEqual({ mean: 3, count: 5 });
    // Self scores in section A: [3,4] → 3.5, never folded into overall.
    expect(a.self).toBeCloseTo(3.5);
  });

  it("never counts a self score in a question overall", () => {
    const { questions } = aggregateReport(baseInput());
    const q1 = questions.find((q) => q.questionId === "q1")!;
    // Non-self [4,2,5] → mean 11/3, count 3 (the self 3 is excluded).
    expect(q1.overall!.count).toBe(3);
    expect(q1.overall!.mean).toBeCloseTo(11 / 3);
    expect(q1.self).toBe(3);
  });
});

describe("aggregateReport — only what is shown leaves the module", () => {
  it("a question carries no per-score counts (they reached the browser unrendered)", () => {
    const { questions } = aggregateReport(baseInput());
    for (const question of questions) {
      expect(Object.keys(question).sort()).toEqual([
        "buckets",
        "comments",
        "description",
        "overall",
        "ownerComment",
        "questionId",
        "sectionId",
        "self",
        "selfComment",
        "text",
      ]);
    }
  });
});

describe("aggregateReport — grouping read from the stored slug", () => {
  it("groups by slug, labels from bucket meta, orders by position", () => {
    const { sections } = aggregateReport(baseInput());
    const a = sections.find((s) => s.sectionId === "sa")!;
    // Section A buckets: peer [4,2,3]→3 (3), leader [5,1]→3 (2), peer first.
    expect(a.buckets).toEqual([
      { slug: "peer", label: "Pares", mean: 3, count: 3 },
      { slug: "leader", label: "Líderes", mean: 3, count: 2 },
    ]);
  });

  it("orders buckets by position regardless of input order", () => {
    const { sections } = aggregateReport(
      baseInput({ buckets: [LEADER, PEER] }),
    );
    const a = sections.find((s) => s.sectionId === "sa")!;
    expect(a.buckets.map((b) => b.slug)).toEqual(["peer", "leader"]);
  });

  it("keeps an unknown slug visible (label = slug, sorted last) and in the overall", () => {
    const input = baseInput({
      // 'manager' has no bucket meta; it must still count and show.
      responses: [r("q3", "peer", 4), r("q3", "manager", 2), r("q3", "self", 5)],
      questions: [Q3],
      sections: [SECTION_B],
    });
    const { sections } = aggregateReport(input);
    const b = sections[0]!;
    // Overall pools peer+manager: [4,2] → 3 over 2 (self 5 excluded).
    expect(b.overall).toEqual({ mean: 3, count: 2 });
    expect(b.buckets).toEqual([
      { slug: "peer", label: "Pares", mean: 4, count: 1 },
      { slug: "manager", label: "manager", mean: 2, count: 1 },
    ]);
  });

  it("treats the synthetic 'general' slug as a non-self bucket", () => {
    const input = baseInput({
      buckets: [{ slug: "general", label: "Geral (Pares + Líderes)", position: 99 }],
      questions: [Q3],
      sections: [SECTION_B],
      responses: [r("q3", "general", 2), r("q3", "general", 4)],
    });
    const { sections } = aggregateReport(input);
    expect(sections[0]!.buckets).toEqual([
      { slug: "general", label: "Geral (Pares + Líderes)", mean: 3, count: 2 },
    ]);
    expect(sections[0]!.overall).toEqual({ mean: 3, count: 2 });
  });
});

describe("aggregateReport — radar, comments, reliability", () => {
  it("builds one radar axis per section in order, overall + self overlay", () => {
    const { radar } = aggregateReport(baseInput());
    expect(radar).toEqual([
      { sectionId: "sa", name: "Comportamental", overall: 3, self: 3.5 },
      { sectionId: "sb", name: "Técnica", overall: 5, self: 2 },
    ]);
  });

  it("lists only non-self comments, with the bucket label, skipping nulls", () => {
    const { questions } = aggregateReport(baseInput());
    const q1 = questions.find((q) => q.questionId === "q1")!;
    // Only the peer "good" survives: leader comment is null, self is excluded.
    expect(q1.comments).toEqual([
      { bucketSlug: "peer", bucketLabel: "Pares", text: "good" },
    ]);
  });

  it("carries each question's interpretation text through", () => {
    const { questions } = aggregateReport(baseInput());
    expect(questions.find((q) => q.questionId === "q1")!.description).toBe(
      "Considere o último semestre.",
    );
    expect(questions.find((q) => q.questionId === "q2")!.description).toBeNull();
  });

  it("shows the self comment apart from the anonymous ones", () => {
    const { questions } = aggregateReport(baseInput());
    const q1 = questions.find((q) => q.questionId === "q1")!;
    expect(q1.selfComment).toBe("myself");
    expect(q1.comments.map((c) => c.text)).not.toContain("myself");
    // q2's self answered without a comment.
    expect(questions.find((q) => q.questionId === "q2")!.selfComment).toBeNull();
  });

  it("withholds the self comment from a reader who may not see it (M0038)", () => {
    const { questions } = aggregateReport(
      baseInput({ includeSelfComments: false }),
    );
    expect(questions.every((q) => q.selfComment === null)).toBe(true);
    // The self score is still there: only the comment is withheld.
    expect(questions.find((q) => q.questionId === "q1")!.self).toBe(3);
  });

  it("flags low reliability below 4 non-self respondents, not at 4", () => {
    expect(aggregateReport(baseInput({ nonSelfRespondentCount: 3 })).lowReliability).toBe(true);
    expect(aggregateReport(baseInput({ nonSelfRespondentCount: 4 })).lowReliability).toBe(false);
  });

  it("counts the feedback owner as a rater for the reliability flag", () => {
    const withOwner = baseInput().responses.concat(r("q1", "feedback_owner", 4));

    // 3 anonymous + the owner: 4 raters feed the means, no caveat.
    const four = aggregateReport(
      baseInput({ nonSelfRespondentCount: 3, responses: withOwner }),
    );
    expect(four.raterCount).toBe(4);
    expect(four.lowReliability).toBe(false);
    // The anonymous count itself is untouched (it is the quorum's basis).
    expect(four.nonSelfRespondentCount).toBe(3);

    // 2 anonymous + the owner: still below 4.
    const three = aggregateReport(
      baseInput({ nonSelfRespondentCount: 2, responses: withOwner }),
    );
    expect(three.raterCount).toBe(3);
    expect(three.lowReliability).toBe(true);
  });

  it("does not count an owner who did not answer", () => {
    const result = aggregateReport(baseInput({ nonSelfRespondentCount: 3 }));
    expect(result.raterCount).toBe(3);
    expect(result.lowReliability).toBe(true);
  });
});

describe("aggregateReport — empty / self-only inputs", () => {
  it("reports no non-self data and null overalls when there are no responses", () => {
    const result = aggregateReport(baseInput({ responses: [], nonSelfRespondentCount: 0 }));
    expect(result.hasAnyNonSelf).toBe(false);
    expect(result.lowReliability).toBe(true);
    expect(result.sections.every((s) => s.overall === null)).toBe(true);
    expect(result.radar.every((a) => a.overall === null && a.self === null)).toBe(true);
  });

  it("hasAnyNonSelf is false when only self answered (never-cut message gate)", () => {
    const result = aggregateReport(
      baseInput({
        responses: [r("q1", "self", 5), r("q2", "self", 4)],
        nonSelfRespondentCount: 0,
      }),
    );
    expect(result.hasAnyNonSelf).toBe(false);
    const a = result.sections.find((s) => s.sectionId === "sa")!;
    expect(a.overall).toBeNull();
    expect(a.self).toBeCloseTo(4.5);
  });
});

describe("aggregateReport — section comments (M0046)", () => {
  const sectionComments = [
    { snapshotSectionId: "sa", evaluatorRole: "peer", comment: "Par sobre a seção A" },
    { snapshotSectionId: "sa", evaluatorRole: "leader", comment: "Líder sobre a seção A" },
    { snapshotSectionId: "sa", evaluatorRole: "self", comment: "Eu sobre a seção A" },
    { snapshotSectionId: "sb", evaluatorRole: "peer", comment: "Par sobre a seção B" },
  ];

  it("puts each comment in its section, labeled by group, with self apart", () => {
    const { sections } = aggregateReport(baseInput({ sectionComments }));
    const a = sections.find((s) => s.sectionId === "sa")!;
    const b = sections.find((s) => s.sectionId === "sb")!;
    expect(a.comments).toEqual([
      { bucketSlug: "peer", bucketLabel: "Pares", text: "Par sobre a seção A" },
      { bucketSlug: "leader", bucketLabel: "Líderes", text: "Líder sobre a seção A" },
    ]);
    expect(a.selfComment).toBe("Eu sobre a seção A");
    expect(b.comments.map((c) => c.text)).toEqual(["Par sobre a seção B"]);
    expect(b.selfComment).toBeNull();
  });

  it("holds the self comment back from a reader who may not see it", () => {
    const { sections } = aggregateReport(
      baseInput({ sectionComments, includeSelfComments: false }),
    );
    const a = sections.find((s) => s.sectionId === "sa")!;
    expect(a.selfComment).toBeNull();
    // And it never falls into the anonymous list instead.
    expect(a.comments.map((c) => c.text)).not.toContain("Eu sobre a seção A");
  });

  it("keeps an identified feedback owner's section comment apart, labeled", () => {
    const { sections } = aggregateReport(
      baseInput({
        buckets: [
          PEER,
          LEADER,
          { slug: "feedback_owner", label: "Responsável pelo feedback: Ana", position: 0 },
        ],
        sectionComments: [
          { snapshotSectionId: "sa", evaluatorRole: "feedback_owner", comment: "Do responsável" },
          { snapshotSectionId: "sa", evaluatorRole: "peer", comment: "De um par" },
        ],
      }),
    );
    const a = sections.find((s) => s.sectionId === "sa")!;
    expect(a.ownerComment).toEqual({
      label: "Responsável pelo feedback: Ana",
      text: "Do responsável",
    });
    expect(a.comments.map((c) => c.text)).toEqual(["De um par"]);
  });

  it("changes no number of the report", () => {
    const numbers = (input: AggregationInput) => {
      const result = aggregateReport(input);
      return {
        sections: result.sections.map((s) => [s.overall, s.self, s.buckets]),
        questions: result.questions.map((q) => [q.overall, q.self, q.buckets]),
        radar: result.radar,
        raterCount: result.raterCount,
        lowReliability: result.lowReliability,
        hasAnyNonSelf: result.hasAnyNonSelf,
      };
    };
    expect(numbers(baseInput({ sectionComments }))).toEqual(numbers(baseInput()));
  });

  it("gives every section empty comment fields when there are none", () => {
    const { sections } = aggregateReport(baseInput());
    for (const section of sections) {
      expect(section.comments).toEqual([]);
      expect(section.selfComment).toBeNull();
      expect(section.ownerComment).toBeNull();
    }
  });
});
