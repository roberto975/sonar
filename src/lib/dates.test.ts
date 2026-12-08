import { describe, expect, it } from "vitest";

import {
  formatDateBRT,
  formatDateTimeBRT,
  formatLongDateBRT,
  parseEndDateBRT,
  parseStartDateBRT,
  toDateInputBRT,
} from "./dates";

// These tests pin the Brasília (UTC−3) anchoring that fixes the response-window
// off-by-one (a picked "fim 30/06" must keep the window open through all of
// 30/06 in Brasília, not close at the start of the day in UTC). See dates.ts.

describe("parseStartDateBRT / parseEndDateBRT", () => {
  it("parses a start date as 00:00 BRT (03:00 UTC)", () => {
    expect(parseStartDateBRT("2026-06-30").toISOString()).toBe(
      "2026-06-30T03:00:00.000Z",
    );
  });

  it("parses an end date as the LAST instant of the day in BRT", () => {
    // 23:59:59.999 BRT == 02:59:59.999 UTC of the NEXT day — so the whole of
    // 30/06 Brasília is inclusive.
    expect(parseEndDateBRT("2026-06-30").toISOString()).toBe(
      "2026-07-01T02:59:59.999Z",
    );
  });

  it("keeps the inclusive end strictly inside the next calendar day's start", () => {
    // The DB CHECK cycles_response_after_evaluation is
    // responseWindowStart >= evaluationPeriodEnd. A window starting the day
    // AFTER the period ends must satisfy it.
    expect(parseStartDateBRT("2026-07-01").getTime()).toBeGreaterThan(
      parseEndDateBRT("2026-06-30").getTime(),
    );
  });

  it("rejects a window that starts the SAME day the period ends", () => {
    // Logically you can't answer about a day still inside the evaluated period.
    expect(parseStartDateBRT("2026-06-30").getTime()).toBeLessThan(
      parseEndDateBRT("2026-06-30").getTime(),
    );
  });
});

describe("formatDateTimeBRT", () => {
  it("renders the Brasília minute, also across UTC midnight", () => {
    expect(formatDateTimeBRT(new Date("2026-12-08T17:05:00Z"))).toBe("08/12/2026 às 14:05");
    expect(formatDateTimeBRT(new Date("2026-12-09T01:30:00Z"))).toBe("08/12/2026 às 22:30");
  });
});

describe("formatDateBRT", () => {
  it("renders the inclusive end as the picked day, not the next UTC day", () => {
    expect(formatDateBRT(parseEndDateBRT("2026-06-30"))).toBe("30/06/2026");
  });

  it("renders a start instant as its own day", () => {
    expect(formatDateBRT(parseStartDateBRT("2026-06-30"))).toBe("30/06/2026");
  });

  it("renders a UTC-midnight legacy value as the Brasília day (previous day)", () => {
    // A pre-fix row stored as UTC midnight is 21:00 BRT of the previous day.
    expect(formatDateBRT(new Date("2026-06-30T00:00:00.000Z"))).toBe(
      "29/06/2026",
    );
  });
});

describe("formatLongDateBRT", () => {
  it("renders the inclusive end with a long month in the picked day", () => {
    expect(formatLongDateBRT(parseEndDateBRT("2026-06-30"))).toBe(
      "30 de junho de 2026",
    );
  });
});

describe("toDateInputBRT", () => {
  it("round-trips an end instant back to the picked calendar day", () => {
    expect(toDateInputBRT(parseEndDateBRT("2026-06-30"))).toBe("2026-06-30");
  });

  it("round-trips a start instant back to the picked calendar day", () => {
    expect(toDateInputBRT(parseStartDateBRT("2026-06-30"))).toBe("2026-06-30");
  });
});
