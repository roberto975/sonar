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
    description: "",
    evaluationPeriodStart: "2025-01-01",
    evaluationPeriodEnd: "2025-06-30",
    responseWindowStart: "2025-07-01",
    responseWindowEnd: "2025-07-31",
    commentsRequired: "false",
    hasSelfAssessment: "true",
    scaleId: VALID_SCALE_ID,
    reportReleaseAt: "2025-08-14",
    ...overrides,
  };
}

describe("Step1Schema report release date (M0041)", () => {
  it("stores the release at 00:00 BRT of the chosen day", () => {
    const parsed = Step1Schema.safeParse(baseInput());
    expect(parsed.success && parsed.data.reportReleaseAt.toISOString()).toBe(
      "2025-08-14T03:00:00.000Z",
    );
  });

  it("accepts the day right after the window ends", () => {
    expect(Step1Schema.safeParse(baseInput({ reportReleaseAt: "2025-08-01" })).success).toBe(
      true,
    );
  });

  it("rejects a release on the window's last day", () => {
    const parsed = Step1Schema.safeParse(baseInput({ reportReleaseAt: "2025-07-31" }));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === "reportReleaseAt")).toBe(true);
    }
  });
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
        reportReleaseAt: "2999-08-14",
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
