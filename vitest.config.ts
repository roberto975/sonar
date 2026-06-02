import { defineConfig } from "vitest/config";

/**
 * Vitest — unit tests for pure domain logic (no DB, no DOM).
 *
 * Sprint 3 lands the first suite: the anonymity-critical class-grouping
 * cascade (`src/lib/anonymity/grouping.ts`) tested against the canonical
 * scenarios in docs/ANONYMITY.md §3.5. Node environment — these are
 * pure functions; no jsdom needed.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
