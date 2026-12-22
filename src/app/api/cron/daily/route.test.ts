import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The cron route's failure reporting (08/12/2026; CLAUDE.md §5): every
 * refusal and every failing step leaves an audit line naming the reason or
 * the step, without the error message. Database, shuffle, e-mail and logger
 * are mocked; the cycle logic itself is covered by db:check and the
 * shuffle tests.
 */

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  runClosingShuffle: vi.fn(),
  dispatchCycleReminders: vi.fn(),
  dispatchCycleResults: vi.fn(),
  dispatchCycleCloseNotices: vi.fn(),
  cronRejected: vi.fn(),
  cronStepFailed: vi.fn(),
  cronRun: vi.fn(),
  bufferDrain: vi.fn(),
}));

vi.mock("@/db", () => ({
  withTenant: (_ctx: unknown, run: (tx: unknown) => Promise<unknown>) =>
    run({ execute: mocks.execute }),
}));
vi.mock("@/lib/auth/system-context", () => ({ SYSTEM_CONTEXT: {} }));
vi.mock("@/lib/anonymity/shuffle", () => ({
  runClosingShuffle: mocks.runClosingShuffle,
}));
vi.mock("@/lib/cycles/dispatch-reminders", () => ({
  dispatchCycleReminders: mocks.dispatchCycleReminders,
}));
vi.mock("@/lib/cycles/dispatch-results", () => ({
  dispatchCycleResults: mocks.dispatchCycleResults,
}));
vi.mock("@/lib/cycles/dispatch-close-notices", () => ({
  dispatchCycleCloseNotices: mocks.dispatchCycleCloseNotices,
}));
vi.mock("@/lib/logger", () => ({
  audit: {
    cronRejected: mocks.cronRejected,
    cronStepFailed: mocks.cronStepFailed,
    cronRun: mocks.cronRun,
    bufferDrain: mocks.bufferDrain,
  },
}));

const { GET } = await import("./route");

const SECRET = "test-secret";
const SHUFFLE = { shuffled: 12, omitted: 0, evaluatees: 3, metaWritten: 3 };

function cronRequest(authorization?: string): Request {
  const headers = authorization ? { authorization } : undefined;
  return new Request("https://sonar.test/api/cron/daily", { headers });
}

function failingQuery(): Error {
  const driverError = Object.assign(new Error("permission denied"), {
    code: "42501",
  });
  return new Error("Failed query: insert\nparams: comentário sigiloso", {
    cause: driverError,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", SECRET);
  mocks.execute.mockResolvedValue({
    rows: [{ result: { timestamp: "now", closed_cycles: 1 } }],
  });
  mocks.runClosingShuffle.mockResolvedValue(SHUFFLE);
  mocks.dispatchCycleReminders.mockResolvedValue({
    cyclesReminded: 1,
    sent: 4,
    failed: 0,
  });
  mocks.dispatchCycleResults.mockResolvedValue({ cycles: 1, sent: 3, failed: 0 });
  mocks.dispatchCycleCloseNotices.mockResolvedValue({ cycles: 0, sent: 0, failed: 0 });
});

describe("GET /api/cron/daily", () => {
  it("logs the reason of a 401 and runs nothing", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(401);
    expect(mocks.cronRejected).toHaveBeenCalledWith({
      route: "daily",
      reason: "secret_not_configured",
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("logs a missing header separately from a wrong one", async () => {
    await GET(cronRequest());
    await GET(cronRequest("Bearer wrong"));

    expect(mocks.cronRejected.mock.calls).toEqual([
      [{ route: "daily", reason: "header_missing" }],
      [{ route: "daily", reason: "header_mismatch" }],
    ]);
  });

  it("logs the run with the number of cycles it closed", async () => {
    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(mocks.cronRun).toHaveBeenCalledWith({
      cyclesClosed: 1,
      shuffled: 12,
      omitted: 0,
      evaluatees: 3,
      metaWritten: 3,
      remindersSent: 4,
      remindersFailed: 0,
    });
    expect(mocks.cronStepFailed).not.toHaveBeenCalled();
  });

  it("names the failing step and the code, never the message, on a 500", async () => {
    mocks.runClosingShuffle.mockRejectedValue(failingQuery());

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(mocks.cronStepFailed).toHaveBeenCalledWith({
      step: "closing_shuffle",
      errorName: "Error",
      errorCode: "42501",
      fatal: true,
    });
    expect(JSON.stringify(mocks.cronStepFailed.mock.calls)).not.toContain(
      "sigiloso",
    );
    expect(mocks.cronRun).not.toHaveBeenCalled();
  });

  it("reports a failure to close cycles as its own step", async () => {
    mocks.execute.mockRejectedValue(failingQuery());

    await GET(cronRequest(`Bearer ${SECRET}`));

    expect(mocks.cronStepFailed).toHaveBeenCalledWith(
      expect.objectContaining({ step: "close_cycles", fatal: true }),
    );
    expect(mocks.runClosingShuffle).not.toHaveBeenCalled();
  });

  it("keeps running when an e-mail step fails, and logs it", async () => {
    mocks.dispatchCycleReminders.mockRejectedValue(new TypeError("boom"));

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(mocks.cronStepFailed).toHaveBeenCalledWith({
      step: "reminders",
      errorName: "TypeError",
      errorCode: null,
      fatal: false,
    });
    expect(mocks.dispatchCycleResults).toHaveBeenCalled();
    expect(mocks.cronRun).toHaveBeenCalledWith(
      expect.objectContaining({ remindersSent: 0, cyclesClosed: 1 }),
    );
  });

  it("takes the closing lock before it closes any cycle", async () => {
    await GET(cronRequest(`Bearer ${SECRET}`));

    const statements = mocks.execute.mock.calls.map(
      ([query]) => new PgDialect().sqlToQuery(query as SQL).sql,
    );
    expect(statements).toHaveLength(2);
    expect(statements[0]).toContain("pg_advisory_xact_lock(");
    expect(statements[1]).toContain("cycle_run_daily()");
  });

  it("logs the drain before the e-mail steps, even when one of them fails", async () => {
    mocks.dispatchCycleReminders.mockRejectedValue(new TypeError("boom"));

    await GET(cronRequest(`Bearer ${SECRET}`));

    expect(mocks.bufferDrain).toHaveBeenCalledWith({
      trigger: "cron",
      evaluatees: 3,
      rows: 12,
      omitted: 0,
      metaWritten: 3,
    });
    const drainOrder = mocks.bufferDrain.mock.invocationCallOrder[0] ?? Infinity;
    const remindersOrder =
      mocks.dispatchCycleReminders.mock.invocationCallOrder[0] ?? 0;
    expect(drainOrder).toBeLessThan(remindersOrder);
  });

  it("logs no drain when the close or the shuffle failed", async () => {
    mocks.runClosingShuffle.mockRejectedValue(failingQuery());

    await GET(cronRequest(`Bearer ${SECRET}`));

    expect(mocks.bufferDrain).not.toHaveBeenCalled();
  });

  it("logs an unknown closed count instead of failing on an odd reply", async () => {
    mocks.execute.mockResolvedValue({ rows: [{ result: "{}" }] });

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(mocks.cronRun).toHaveBeenCalledWith(
      expect.objectContaining({ cyclesClosed: null }),
    );
  });
});
