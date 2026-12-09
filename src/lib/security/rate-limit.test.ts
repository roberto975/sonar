/**
 * The limiter fails open by design (see rate-limit.ts). These tests pin the
 * two halves of that decision: a request is never refused because the
 * backend broke, and the breakage never stays silent or leaks the key.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  limit: vi.fn(),
  rateLimitUnavailable: vi.fn(),
}));

vi.mock("@upstash/redis", () => ({ Redis: class {} }));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow() {
      return {};
    }
    limit = mocks.limit;
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/logger", () => ({
  audit: { rateLimitUnavailable: mocks.rateLimitUnavailable },
}));

async function loadLimiter(options: { configured: boolean }) {
  vi.resetModules();
  vi.stubEnv(
    "UPSTASH_REDIS_REST_URL",
    options.configured ? "https://limiter.invalid" : "",
  );
  vi.stubEnv(
    "UPSTASH_REDIS_REST_TOKEN",
    options.configured ? "placeholder" : "",
  );
  return import("./rate-limit");
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.limit.mockReset();
  mocks.rateLimitUnavailable.mockReset();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("checkRateLimit", () => {
  it("allows a request under both limits", async () => {
    mocks.limit.mockResolvedValue({ success: true });
    const { checkRateLimit } = await loadLimiter({ configured: true });

    expect(await checkRateLimit("login", "203.0.113.7", "ana@example.com")).toEqual({
      ok: true,
    });
    expect(mocks.limit).toHaveBeenCalledTimes(2);
    expect(mocks.rateLimitUnavailable).not.toHaveBeenCalled();
  });

  it("blocks when the per-target limit is spent", async () => {
    mocks.limit
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false });
    const { checkRateLimit } = await loadLimiter({ configured: true });

    expect(await checkRateLimit("login", "203.0.113.7", "ana@example.com")).toEqual({
      ok: false,
    });
  });

  it("fails open when the backend breaks, and reports it once per scope", async () => {
    // The failure this guards against: the backend answers 200 with an
    // error body and the client throws while reading it.
    mocks.limit.mockRejectedValue(new TypeError("res.map is not a function"));
    const { checkRateLimit } = await loadLimiter({ configured: true });

    expect((await checkRateLimit("login", "203.0.113.7", "ana@example.com")).ok).toBe(true);
    expect((await checkRateLimit("login", "203.0.113.7", "ana@example.com")).ok).toBe(true);

    expect(mocks.rateLimitUnavailable).toHaveBeenCalledTimes(1);
    expect(mocks.rateLimitUnavailable).toHaveBeenCalledWith({
      scope: "login",
      reason: "check_failed",
      errorName: "TypeError",
      errorCode: null,
    });

    await checkRateLimit("password_reset", "203.0.113.7");
    expect(mocks.rateLimitUnavailable).toHaveBeenCalledTimes(2);
  });

  it("never logs the error message, which can quote the key", async () => {
    mocks.limit.mockRejectedValue(
      new Error('ERR max requests, command was: ["evalsha","login:203.0.113.7:ana@example.com"]'),
    );
    const { checkRateLimit } = await loadLimiter({ configured: true });

    await checkRateLimit("login", "203.0.113.7", "ana@example.com");

    const logged = JSON.stringify(consoleError.mock.calls);
    expect(logged).not.toContain("ana@example.com");
    expect(logged).not.toContain("203.0.113.7");
    expect(JSON.stringify(mocks.rateLimitUnavailable.mock.calls)).not.toContain(
      "ana@example.com",
    );
  });

  it("reports a production deployment without credentials", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { checkRateLimit } = await loadLimiter({ configured: false });

    expect((await checkRateLimit("login", "203.0.113.7")).ok).toBe(true);
    expect(mocks.rateLimitUnavailable).toHaveBeenCalledWith({
      scope: "login",
      reason: "not_configured",
      errorName: null,
      errorCode: null,
    });
  });

  it("stays quiet without credentials outside production (local dev)", async () => {
    const { checkRateLimit } = await loadLimiter({ configured: false });

    expect((await checkRateLimit("login", "203.0.113.7")).ok).toBe(true);
    expect(mocks.rateLimitUnavailable).not.toHaveBeenCalled();
  });
});

describe("checkAccountRateLimit", () => {
  it("fails open and reports when the backend breaks", async () => {
    mocks.limit.mockRejectedValue(new TypeError("res.map is not a function"));
    const { checkAccountRateLimit } = await loadLimiter({ configured: true });

    expect((await checkAccountRateLimit("password_reset", "ana@example.com")).ok).toBe(true);
    expect(mocks.rateLimitUnavailable).toHaveBeenCalledWith({
      scope: "password_reset",
      reason: "check_failed",
      errorName: "TypeError",
      errorCode: null,
    });
  });
});
