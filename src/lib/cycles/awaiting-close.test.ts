import { describe, expect, it } from "vitest";

import { parseEndDateBRT } from "@/lib/dates";

import { isAwaitingClose } from "./awaiting-close";

const WINDOW_END = parseEndDateBRT("2026-12-09");
const MINUTE = 60 * 1000;

function at(offsetMs: number): Date {
  return new Date(WINDOW_END.getTime() + offsetMs);
}

describe("isAwaitingClose", () => {
  it("is false while the window is open", () => {
    expect(
      isAwaitingClose({ status: "active", responseWindowEnd: WINDOW_END }, at(-MINUTE)),
    ).toBe(false);
  });

  it("is true from the end of the window, like cycle_run_daily (<= now)", () => {
    const cycle = { status: "active", responseWindowEnd: WINDOW_END };

    expect(isAwaitingClose(cycle, at(0))).toBe(true);
    expect(isAwaitingClose(cycle, at(12 * 60 * MINUTE))).toBe(true);
  });

  it("is false once the cycle is closed, and for drafts", () => {
    expect(
      isAwaitingClose({ status: "closed", responseWindowEnd: WINDOW_END }, at(MINUTE)),
    ).toBe(false);
    expect(
      isAwaitingClose({ status: "draft", responseWindowEnd: WINDOW_END }, at(MINUTE)),
    ).toBe(false);
  });
});
