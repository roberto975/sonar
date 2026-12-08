import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import { defaultReleaseYmd, isReportReleased } from "./release";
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

describe("getReportStatus with a release date", () => {
  it("shows 'scheduled' to the evaluatee before the release, whatever the quorum", () => {
    const release = { releaseAt: RELEASE, now: BEFORE };
    expect(getReportStatus("closed", 5, release)).toBe("scheduled");
    expect(getReportStatus("closed", 0, release)).toBe("scheduled");
  });

  it("falls back to the quorum rule once released", () => {
    const release = { releaseAt: RELEASE, now: RELEASE };
    expect(getReportStatus("closed", 2, release)).toBe("available");
    expect(getReportStatus("closed", 1, release)).toBe("unavailable");
  });

  it("is not gated for readers who pass no release (administration)", () => {
    expect(getReportStatus("closed", 2)).toBe("available");
  });

  it("keeps 'collecting' while the cycle is open", () => {
    expect(getReportStatus("active", 3, { releaseAt: RELEASE, now: BEFORE })).toBe(
      "collecting",
    );
  });
});
