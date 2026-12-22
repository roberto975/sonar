import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import { ownerReleaseNote } from "./release-copy";

const RELEASE = parseStartDateBRT("2026-12-24");
const BEFORE = new Date(RELEASE.getTime() - 1);
const BASE = {
  who: "a pessoa",
  status: "available",
  releaseAt: RELEASE,
  earlyReleasedAt: null,
  now: BEFORE,
} as const;

describe("ownerReleaseNote", () => {
  it("offers the early release while the date is ahead", () => {
    expect(ownerReleaseNote(BASE)).toBe(
      "a pessoa lê o próprio relatório em 24/12/2026, ou antes, se você liberar",
    );
  });

  it("speaks of the notice, not of a report, when there was no quorum", () => {
    expect(ownerReleaseNote({ ...BASE, who: "Carla", status: "unavailable" })).toBe(
      "Carla só fica sabendo em 24/12/2026 que não houve relatório, ou antes, se você liberar o aviso",
    );
  });

  it("says when the owner released, whatever the date", () => {
    const earlyReleasedAt = parseStartDateBRT("2026-12-20");
    expect(ownerReleaseNote({ ...BASE, earlyReleasedAt })).toBe(
      "liberado por você em 20/12/2026",
    );
    expect(ownerReleaseNote({ ...BASE, earlyReleasedAt, now: RELEASE })).toBe(
      "liberado por você em 20/12/2026",
    );
  });

  it("stops offering once the date has come", () => {
    expect(ownerReleaseNote({ ...BASE, now: RELEASE })).toBe(
      "a pessoa lê o próprio relatório desde 24/12/2026",
    );
    expect(ownerReleaseNote({ ...BASE, status: "unavailable", now: RELEASE })).toBe(
      "desde 24/12/2026, a pessoa sabe que não houve relatório",
    );
  });

  it("only gives the date while the cycle is still open", () => {
    expect(ownerReleaseNote({ ...BASE, status: "collecting" })).toBe(
      "a pessoa lê o próprio relatório em 24/12/2026",
    );
  });

  it("says nothing for a cycle without a release date", () => {
    expect(ownerReleaseNote({ ...BASE, releaseAt: null })).toBeNull();
  });
});
