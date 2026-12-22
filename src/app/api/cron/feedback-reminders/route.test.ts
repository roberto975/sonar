import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The 08:00 BRT cron route: who may call it and what it leaves in the audit
 * trail. The dispatcher, the system context and the logger are mocked; the
 * day rule is covered by feedback-reminder-schedule.test.ts.
 */

const mocks = vi.hoisted(() => ({
  dispatchFeedbackReminders: vi.fn(),
  cronRejected: vi.fn(),
  cronStepFailed: vi.fn(),
  feedbackRemindersRun: vi.fn(),
}));

vi.mock("@/lib/auth/system-context", () => ({ SYSTEM_CONTEXT: {} }));
vi.mock("@/lib/cycles/dispatch-feedback-reminders", () => ({
  dispatchFeedbackReminders: mocks.dispatchFeedbackReminders,
}));
vi.mock("@/lib/logger", () => ({
  audit: {
    cronRejected: mocks.cronRejected,
    cronStepFailed: mocks.cronStepFailed,
    feedbackRemindersRun: mocks.feedbackRemindersRun,
  },
}));

const { GET } = await import("./route");

const SECRET = "test-secret";

function cronRequest(authorization?: string): Request {
  const headers = authorization ? { authorization } : undefined;
  return new Request("https://sonar.test/api/cron/feedback-reminders", {
    headers,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", SECRET);
  mocks.dispatchFeedbackReminders.mockResolvedValue({
    cycles: 1,
    sent: 2,
    failed: 0,
  });
});

describe("GET /api/cron/feedback-reminders", () => {
  it("refuses without the secret, names its own route, and sends nothing", async () => {
    const missing = await GET(cronRequest());
    const wrong = await GET(cronRequest("Bearer wrong"));

    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(mocks.cronRejected.mock.calls).toEqual([
      [{ route: "feedback_reminders", reason: "header_missing" }],
      [{ route: "feedback_reminders", reason: "header_mismatch" }],
    ]);
    expect(mocks.dispatchFeedbackReminders).not.toHaveBeenCalled();
  });

  it("refuses when the deployment has no secret", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(401);
    expect(mocks.cronRejected).toHaveBeenCalledWith({
      route: "feedback_reminders",
      reason: "secret_not_configured",
    });
  });

  it("logs the run with its counts", async () => {
    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(mocks.feedbackRemindersRun).toHaveBeenCalledWith({
      cycles: 1,
      sent: 2,
      failed: 0,
    });
    expect(mocks.cronStepFailed).not.toHaveBeenCalled();
  });

  it("logs a quiet day too, so a missing line means the route was not called", async () => {
    mocks.dispatchFeedbackReminders.mockResolvedValue({
      cycles: 0,
      sent: 0,
      failed: 0,
    });

    await GET(cronRequest(`Bearer ${SECRET}`));

    expect(mocks.feedbackRemindersRun).toHaveBeenCalledWith({
      cycles: 0,
      sent: 0,
      failed: 0,
    });
  });

  it("names the step and the code, never the message, when it fails", async () => {
    const driverError = Object.assign(new Error("permission denied"), {
      code: "42501",
    });
    mocks.dispatchFeedbackReminders.mockRejectedValue(
      new Error("Failed query: select\nparams: nome@empresa.com", {
        cause: driverError,
      }),
    );

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(mocks.cronStepFailed).toHaveBeenCalledWith({
      step: "feedback_reminders",
      errorName: "Error",
      errorCode: "42501",
      fatal: true,
    });
    expect(JSON.stringify(mocks.cronStepFailed.mock.calls)).not.toContain(
      "empresa.com",
    );
    expect(mocks.feedbackRemindersRun).not.toHaveBeenCalled();
  });
});
