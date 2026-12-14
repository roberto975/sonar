import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/avaliacoes gates (decision 08/12/2026, CLAUDE.md §7): every outcome is
 * a typed JSON body the form can show without losing the answers. Session,
 * context and the write itself are mocked; the write's rules live in
 * src/lib/evaluations/submit.ts.
 */

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getCompanyContext: vi.fn(),
  submitEvaluation: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/auth/context", () => ({
  getCompanyContext: mocks.getCompanyContext,
}));
vi.mock("@/lib/evaluations/submit", () => ({
  submitEvaluation: mocks.submitEvaluation,
}));

const { POST } = await import("./route");

const HOST = "app.example.com";
const PAYLOAD = { assignmentId: "a", answers: [] };
const MEMBER = { role: "member", userId: "u1", companyId: "c1" };

function submit(
  body: string = JSON.stringify(PAYLOAD),
  origin = `https://${HOST}`,
): Request {
  return new Request(`https://${HOST}/api/avaliacoes`, {
    method: "POST",
    headers: { origin, host: HOST, "content-type": "application/json" },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "u1", isActive: true } });
  mocks.getCompanyContext.mockResolvedValue(MEMBER);
  mocks.submitEvaluation.mockResolvedValue({ ok: true });
});

describe("POST /api/avaliacoes", () => {
  it("records the evaluation for the session's context", async () => {
    const response = await POST(submit());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.submitEvaluation).toHaveBeenCalledWith(MEMBER, PAYLOAD);
  });

  it("refuses another site before reading the session", async () => {
    const response = await POST(submit(undefined, "https://evil.example.net"));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: "forbidden" });
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it("answers session_expired instead of redirecting to the login", async () => {
    mocks.auth.mockResolvedValue(null);

    const response = await POST(submit());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ reason: "session_expired" });
    expect(mocks.submitEvaluation).not.toHaveBeenCalled();
  });

  it("refuses a deactivated user, like the proxy does for pages", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "u1", isActive: false } });

    const response = await POST(submit());

    expect(await response.json()).toMatchObject({ reason: "forbidden" });
    expect(mocks.submitEvaluation).not.toHaveBeenCalled();
  });

  it("answers invalid for a body that is not JSON", async () => {
    const response = await POST(submit("not json"));

    expect(await response.json()).toMatchObject({ reason: "invalid" });
  });

  it("passes the write's typed outcome through", async () => {
    mocks.submitEvaluation.mockResolvedValue({
      ok: false,
      reason: "already_submitted",
      error: "Esta avaliação já foi enviada.",
    });

    const response = await POST(submit());

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ reason: "already_submitted" });
  });

  it("answers failed on a database error and logs no message", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.submitEvaluation.mockRejectedValue(
      new Error("Failed query: insert\nparams: comentário sigiloso", {
        cause: Object.assign(new Error("timeout"), { code: "57014" }),
      }),
    );

    const response = await POST(submit());

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ reason: "failed" });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("sigiloso");
    expect(consoleError).toHaveBeenCalledWith("[avaliacoes] submit failed:", {
      errorName: "Error",
      errorCode: "57014",
    });
    consoleError.mockRestore();
  });
});
