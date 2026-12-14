import { describe, expect, it } from "vitest";

import { Step1Schema } from "./schema";

// Integration coverage for the BRT date parsing wired into the wizard's Step 1.
// Dates are kept well in the past so the retrospective-period check (the
// evaluated period must already be over) passes deterministically regardless
// of when the suite runs.

const VALID_SCALE_ID = "11111111-1111-4111-8111-111111111111";

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    name: "Ciclo 2025-H1",
    description: "Apoiar o plano de desenvolvimento individual.",
    evaluationPeriodStart: "2025-01-01",
    evaluationPeriodEnd: "2025-06-30",
    responseWindowStart: "2025-07-01",
    responseWindowEnd: "2025-07-31",
    commentsRequired: "false",
    sectionCommentsRequired: "false",
    hasSelfAssessment: "true",
    scaleId: VALID_SCALE_ID,
    releaseGapDays: "14",
    ...overrides,
  };
}

describe("Step1Schema purpose (required since 14/12/2026)", () => {
  function purposeIssue(description: unknown): string | undefined {
    const parsed = Step1Schema.safeParse(baseInput({ description }));
    if (parsed.success) return undefined;
    return parsed.error.issues.find((issue) => issue.path[0] === "description")
      ?.message;
  }

  it("keeps the purpose, trimmed", () => {
    const parsed = Step1Schema.safeParse(
      baseInput({ description: "  Preparar as devolutivas de 2027.  " }),
    );
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.description).toBe("Preparar as devolutivas de 2027.");
  });

  it.each([
    ["an empty field", ""],
    ["only spaces", "   \n  "],
    ["a missing field", null],
  ])("refuses %s", (_label, description) => {
    expect(purposeIssue(description)).toBe("Explique o propósito do ciclo.");
  });

  it("accepts 500 characters and refuses 501", () => {
    expect(purposeIssue("a".repeat(500))).toBeUndefined();
    expect(purposeIssue("a".repeat(501))).toBe("Máximo 500 caracteres.");
  });
});

describe("Step1Schema section comments (M0046)", () => {
  function storedMode(sectionCommentsRequired: unknown): string | undefined {
    const parsed = Step1Schema.safeParse(baseInput({ sectionCommentsRequired }));
    return parsed.success ? parsed.data.sectionComments : undefined;
  }

  it("stores 'required' when the toggle is on", () => {
    expect(storedMode("true")).toBe("required");
    expect(storedMode("on")).toBe("required");
  });

  it("stores 'optional', never 'off', when the toggle is off or absent", () => {
    expect(storedMode("false")).toBe("optional");
    // An unchecked checkbox is simply not in the form data.
    expect(storedMode(null)).toBe("optional");
  });
});

describe("Step1Schema report release (M0041; days after the window, 09/12/2026)", () => {
  it("stores the release at 00:00 BRT, 14 days after the window's last day", () => {
    const parsed = Step1Schema.safeParse(baseInput());
    expect(parsed.success && parsed.data.reportReleaseAt.toISOString()).toBe(
      "2025-08-14T03:00:00.000Z",
    );
  });

  it("follows the window when its last day changes", () => {
    const parsed = Step1Schema.safeParse(
      baseInput({ responseWindowEnd: "2025-07-10" }),
    );
    expect(parsed.success && parsed.data.reportReleaseAt.toISOString()).toBe(
      "2025-07-24T03:00:00.000Z",
    );
  });

  it("accepts 1 day (the day right after the window ends) and 30 days", () => {
    const oneDay = Step1Schema.safeParse(baseInput({ releaseGapDays: "1" }));
    expect(oneDay.success && oneDay.data.reportReleaseAt.toISOString()).toBe(
      "2025-08-01T03:00:00.000Z",
    );
    const thirtyDays = Step1Schema.safeParse(baseInput({ releaseGapDays: "30" }));
    expect(
      thirtyDays.success && thirtyDays.data.reportReleaseAt.toISOString(),
    ).toBe("2025-08-30T03:00:00.000Z");
  });

  it.each(["0", "31", "-3", "2.5", "", "abc", null])(
    "rejects %s days",
    (releaseGapDays) => {
      const parsed = Step1Schema.safeParse(baseInput({ releaseGapDays }));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(
          parsed.error.issues.some((i) => i.path[0] === "releaseGapDays"),
        ).toBe(true);
      }
    },
  );
});

describe("Step1Schema dates", () => {
  it("accepts a valid past period with a window starting after it", () => {
    const parsed = Step1Schema.safeParse(baseInput());
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      // The END date is inclusive — last instant of 31/07 in BRT (02:59 UTC of 01/08).
      expect(parsed.data.responseWindowEnd.toISOString()).toBe(
        "2025-08-01T02:59:59.999Z",
      );
      expect(parsed.data.responseWindowStart.toISOString()).toBe(
        "2025-07-01T03:00:00.000Z",
      );
    }
  });

  it("rejects a window that starts the same day the evaluated period ends", () => {
    const parsed = Step1Schema.safeParse(
      baseInput({ responseWindowStart: "2025-06-30" }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(
        parsed.error.issues.some((i) => i.path[0] === "responseWindowStart"),
      ).toBe(true);
    }
  });

  it("rejects an evaluated period that has not ended yet", () => {
    const parsed = Step1Schema.safeParse(
      baseInput({
        evaluationPeriodStart: "2999-01-01",
        evaluationPeriodEnd: "2999-06-30",
        responseWindowStart: "2999-07-01",
        responseWindowEnd: "2999-07-31",
      }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(
        parsed.error.issues.some((i) => i.path[0] === "evaluationPeriodEnd"),
      ).toBe(true);
    }
  });
});
