import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import {
  defaultReleaseYmd,
  isReportReleased,
  isValidReleaseGap,
  releaseGapDays,
  releaseYmd,
} from "./release";
import { getReportStatus } from "./status";

const RELEASE = parseStartDateBRT("2026-12-24");
const BEFORE = new Date(RELEASE.getTime() - 1);

describe("isReportReleased", () => {
  it("is released from 00:00 BRT of the release day on", () => {
    expect(isReportReleased(RELEASE, BEFORE)).toBe(false);
    expect(isReportReleased(RELEASE, RELEASE)).toBe(true);
  });

  it("treats a cycle without a release date (pre-M0041) as released", () => {
    expect(isReportReleased(null, BEFORE)).toBe(true);
  });
});

describe("defaultReleaseYmd", () => {
  it("is 14 days after the window's last day, across months and years", () => {
    expect(defaultReleaseYmd("2026-12-10")).toBe("2026-12-24");
    expect(defaultReleaseYmd("2026-12-25")).toBe("2027-01-08");
  });
});

describe("release gap in days", () => {
  it("derives the release day from the window's last day and the gap", () => {
    expect(releaseYmd("2026-12-09", 1)).toBe("2026-12-10");
    expect(releaseYmd("2026-12-09", 30)).toBe("2027-01-08");
  });

  it("reads the gap back from the two days", () => {
    expect(releaseGapDays("2026-12-09", "2026-12-10")).toBe(1);
    expect(releaseGapDays("2026-12-09", "2026-12-23")).toBe(14);
    expect(releaseGapDays("2026-12-09", "2027-01-22")).toBe(44);
    expect(releaseGapDays("2026-12-09", "2026-12-09")).toBe(0);
  });

  it("accepts whole days from 1 to 30 only", () => {
    expect([1, 14, 30].every(isValidReleaseGap)).toBe(true);
    expect([0, 31, 44, 2.5, Number.NaN].some(isValidReleaseGap)).toBe(false);
  });
});

describe("getReportStatus with a release date", () => {
  it("shows 'scheduled' to the evaluatee before the release, whatever the quorum", () => {
    const release = { releaseAt: RELEASE, now: BEFORE };
    expect(getReportStatus("closed", true, release)).toBe("scheduled");
    expect(getReportStatus("closed", false, release)).toBe("scheduled");
  });

  it("falls back to the quorum verdict once released", () => {
    const release = { releaseAt: RELEASE, now: RELEASE };
    expect(getReportStatus("closed", true, release)).toBe("available");
    expect(getReportStatus("closed", false, release)).toBe("unavailable");
  });

  it("is not gated for readers who pass no release (administration)", () => {
    expect(getReportStatus("closed", true)).toBe("available");
    expect(getReportStatus("closed", false)).toBe("unavailable");
  });

  it("keeps 'collecting' while the cycle is open", () => {
    expect(getReportStatus("active", true, { releaseAt: RELEASE, now: BEFORE })).toBe(
      "collecting",
    );
  });
});
