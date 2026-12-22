import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import {
  defaultReleaseYmd,
  earlyReleaseBlock,
  isReportReleased,
  isValidReleaseGap,
  releaseGapDays,
  releaseYmd,
} from "./release";
import { getReportStatus } from "./status";

const RELEASE = parseStartDateBRT("2026-12-24");
const BEFORE = new Date(RELEASE.getTime() - 1);
/** Before the date, with no early release by the feedback owner. */
const WAITING = { releaseAt: RELEASE, releasedEarly: false, now: BEFORE };

describe("isReportReleased", () => {
  it("is released from 00:00 BRT of the release day on", () => {
    expect(isReportReleased(WAITING)).toBe(false);
    expect(isReportReleased({ ...WAITING, now: RELEASE })).toBe(true);
  });

  it("treats a cycle without a release date (pre-M0041) as released", () => {
    expect(isReportReleased({ ...WAITING, releaseAt: null })).toBe(true);
  });

  it("is released before the date once the feedback owner released early", () => {
    expect(isReportReleased({ ...WAITING, releasedEarly: true })).toBe(true);
  });
});

describe("earlyReleaseBlock", () => {
  it("lets the owner release a closed cycle whose date is still ahead", () => {
    expect(earlyReleaseBlock({ cycleClosed: true, release: WAITING })).toBeNull();
  });

  it("blocks while the cycle is open, whatever else is true", () => {
    expect(earlyReleaseBlock({ cycleClosed: false, release: WAITING })).toBe(
      "cycle_open",
    );
  });

  it("blocks a second release", () => {
    expect(
      earlyReleaseBlock({
        cycleClosed: true,
        release: { ...WAITING, releasedEarly: true },
      }),
    ).toBe("already_released");
  });

  it("blocks once the date has come, and in cycles without a date", () => {
    expect(
      earlyReleaseBlock({ cycleClosed: true, release: { ...WAITING, now: RELEASE } }),
    ).toBe("date_reached");
    expect(
      earlyReleaseBlock({
        cycleClosed: true,
        release: { ...WAITING, releaseAt: null },
      }),
    ).toBe("date_reached");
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
    expect(getReportStatus("closed", true, WAITING)).toBe("scheduled");
    expect(getReportStatus("closed", false, WAITING)).toBe("scheduled");
  });

  it("falls back to the quorum verdict once released", () => {
    const release = { ...WAITING, now: RELEASE };
    expect(getReportStatus("closed", true, release)).toBe("available");
    expect(getReportStatus("closed", false, release)).toBe("unavailable");
  });

  it("falls back to the quorum verdict before the date after an early release", () => {
    const release = { ...WAITING, releasedEarly: true };
    expect(getReportStatus("closed", true, release)).toBe("available");
    // No quorum: what the owner released is the notice that there is no report.
    expect(getReportStatus("closed", false, release)).toBe("unavailable");
  });

  it("is not gated for readers who pass no release (administration)", () => {
    expect(getReportStatus("closed", true)).toBe("available");
    expect(getReportStatus("closed", false)).toBe("unavailable");
  });

  it("keeps 'collecting' while the cycle is open", () => {
    expect(getReportStatus("active", true, WAITING)).toBe("collecting");
    // A release row cannot exist before the close; even so, no report yet.
    expect(getReportStatus("active", true, { ...WAITING, releasedEarly: true })).toBe(
      "collecting",
    );
  });
});
