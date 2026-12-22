import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import {
  daysUntilRelease,
  isFeedbackReminderDay,
  wasRemindedToday,
} from "./feedback-reminder-schedule";

/** Release at 00:00 BRT of 24/12/2026 (03:00 UTC). */
const RELEASE = parseStartDateBRT("2026-12-24");
/** 08:00 BRT (11:00 UTC) of a December 2026 day: when the cron runs. */
const at8 = (day: number) => new Date(`2026-12-${day}T11:00:00.000Z`);

describe("daysUntilRelease", () => {
  it("counts Brasília calendar days, not 24-hour periods", () => {
    expect(daysUntilRelease(RELEASE, at8(23))).toBe(1);
    expect(daysUntilRelease(RELEASE, at8(21))).toBe(3);
    expect(daysUntilRelease(RELEASE, at8(24))).toBe(0);
    expect(daysUntilRelease(RELEASE, at8(25))).toBe(-1);
  });

  it("uses the Brasília day when UTC is already on the next one", () => {
    // 23:30 BRT of 22/12 is 02:30 UTC of 23/12: still two days ahead.
    const lateEvening = new Date("2026-12-23T02:30:00.000Z");
    expect(daysUntilRelease(RELEASE, lateEvening)).toBe(2);
  });
});

describe("isFeedbackReminderDay", () => {
  it("is true on D-3, D-2 and D-1 only", () => {
    const reminded = [19, 20, 21, 22, 23, 24, 25].filter((day) =>
      isFeedbackReminderDay(RELEASE, at8(day)),
    );
    expect(reminded).toEqual([21, 22, 23]);
  });

  it("works across a month boundary", () => {
    const release = parseStartDateBRT("2027-01-02");
    expect(isFeedbackReminderDay(release, new Date("2026-12-30T11:00:00.000Z"))).toBe(true);
    expect(isFeedbackReminderDay(release, new Date("2026-12-29T11:00:00.000Z"))).toBe(false);
  });
});

describe("wasRemindedToday", () => {
  it("is false for a cycle never reminded and for a reminder of another day", () => {
    expect(wasRemindedToday(null, at8(22))).toBe(false);
    expect(wasRemindedToday(at8(21), at8(22))).toBe(false);
  });

  it("is true for any earlier moment of the same Brasília day", () => {
    expect(wasRemindedToday(at8(22), at8(22))).toBe(true);
    // 00:10 BRT of 22/12, a run by hand later that day.
    const justAfterMidnight = new Date("2026-12-22T03:10:00.000Z");
    expect(wasRemindedToday(justAfterMidnight, new Date("2026-12-22T20:00:00.000Z"))).toBe(true);
  });
});
