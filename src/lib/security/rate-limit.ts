import { createHash } from "node:crypto";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { headers } from "next/headers";

import { summarizeError, type ErrorSummary } from "@/lib/error-summary";
import { audit } from "@/lib/logger";

/**
 * Sonar — rate limiting for sensitive pre-auth routes (Sprint 4 hardening).
 *
 * Backed by Upstash Redis (REST). Two limiters, both sliding-window:
 *
 *   - `perSource`: 20 req/min keyed by client IP — the broad brake against
 *     automated abuse from one origin.
 *   - `perTarget`: 5 req/min keyed by IP+target (e.g. the login email) — the
 *     tight brake against brute-forcing one account. Keyed WITH the IP so an
 *     attacker can't lock a victim out of their own login by spamming the
 *     victim's email (classic DoS-via-rate-limit).
 *   - `perAccount`: 3 req/15min keyed by the account alone, across IPs
 *     (`checkAccountRateLimit`). Only for flows that SEND something to the
 *     account, like "Esqueci minha senha": there the risk is flooding the
 *     victim's inbox from many IPs, not locking them out. The key is the
 *     SHA-256 of the account, so no e-mail address is stored at Upstash.
 *
 * FAIL-OPEN by design: if the env vars are absent (local dev) or Upstash is
 * unreachable, the check allows the request and logs a warning. Rationale:
 * login availability beats rate limiting — brute force is independently
 * slowed by bcrypt-12 (~250ms/attempt) and the timing-equal generic error
 * (ANONYMITY.md §3.8.1); the limiter is defense-in-depth, not the wall.
 *
 * Failing open must not be silent: every time the limiter cannot answer,
 * the external audit trail gets `security.rate_limit_unavailable` (one line
 * per scope every 10 minutes per server instance). Without that line the
 * brake can be off with nobody noticing. One way it happens: the backend
 * answers HTTP 200 with an error body, the client throws while reading it,
 * and every request goes through.
 *
 * What is logged: scope + decision only — never passwords, never tokens,
 * never full identifiers (CLAUDE.md §7 logging rules). A failed check logs
 * the error's name and code, not its message: an Upstash error quotes the
 * command, and the command holds the key (IP and, on login, the e-mail).
 */

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;

const redis = url && token ? new Redis({ url, token }) : null;

if (!redis && process.env.NODE_ENV === "production") {
  console.warn(
    "[rate-limit] UPSTASH_REDIS_REST_URL/TOKEN not set — rate limiting DISABLED.",
  );
}

const perSource = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(20, "60 s"),
      prefix: "rl:src",
      analytics: false,
    })
  : null;

const perTarget = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(5, "60 s"),
      prefix: "rl:tgt",
      analytics: false,
    })
  : null;

const perAccount = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(3, "15 m"),
      prefix: "rl:acct",
      analytics: false,
    })
  : null;

/** Client IP from the proxy headers Vercel sets. "unknown" pools requests
 *  without one (local dev) into a single bucket — harmless there. */
export async function getClientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return h.get("x-real-ip") ?? "unknown";
}

export interface RateLimitDecision {
  ok: boolean;
}

/** An outage has to show up in the trail, not flood it: one line per scope
 *  in this window. Module state, so it is per server instance. */
const UNAVAILABLE_REPORT_INTERVAL_MS = 10 * 60 * 1000;
const lastUnavailableReportAt = new Map<string, number>();

function reportUnavailable(
  scope: string,
  reason: "not_configured" | "check_failed",
  summary: ErrorSummary | null,
): void {
  const now = Date.now();
  const last = lastUnavailableReportAt.get(scope);
  if (last !== undefined && now - last < UNAVAILABLE_REPORT_INTERVAL_MS) return;
  lastUnavailableReportAt.set(scope, now);
  audit.rateLimitUnavailable({
    scope,
    reason,
    errorName: summary?.errorName ?? null,
    errorCode: summary?.errorCode ?? null,
  });
}

/** A check threw: allow the request (fail-open) and leave the outage in
 *  the logs and in the trail, with the error's name and code only. */
function allowAfterFailure(scope: string, error: unknown): RateLimitDecision {
  const summary = summarizeError(error);
  console.error("[rate-limit] check failed, allowing request:", summary);
  reportUnavailable(scope, "check_failed", summary);
  return { ok: true };
}

/** No limiter in this deployment: allow, and say so in production. */
function allowUnconfigured(scope: string): RateLimitDecision {
  if (process.env.NODE_ENV === "production") {
    reportUnavailable(scope, "not_configured", null);
  }
  return { ok: true };
}

/**
 * `scope` namespaces the counters (e.g. "login", "onboarding"); `source` is
 * the client IP; `target` (optional) engages the tighter per-target limiter
 * (e.g. the normalized login email).
 */
export async function checkRateLimit(
  scope: string,
  source: string,
  target?: string,
): Promise<RateLimitDecision> {
  if (!perSource || !perTarget) return allowUnconfigured(scope);

  try {
    const sourceResult = await perSource.limit(`${scope}:${source}`);
    if (!sourceResult.success) {
      console.warn(`[rate-limit] blocked scope=${scope} by=source`);
      return { ok: false };
    }
    if (target !== undefined) {
      const targetResult = await perTarget.limit(
        `${scope}:${source}:${target}`,
      );
      if (!targetResult.success) {
        console.warn(`[rate-limit] blocked scope=${scope} by=target`);
        return { ok: false };
      }
    }
    return { ok: true };
  } catch (err) {
    // Upstash outage must not take the login down with it (fail-open).
    return allowAfterFailure(scope, err);
  }
}

/**
 * Per-account brake, independent of the IP (see the header). The caller
 * decides what a block means; "Esqueci minha senha" drops the request
 * silently, and the last link already sent stays valid.
 */
export async function checkAccountRateLimit(
  scope: string,
  account: string,
): Promise<RateLimitDecision> {
  if (!perAccount) return allowUnconfigured(scope);
  const accountKey = createHash("sha256").update(account).digest("hex");
  try {
    const result = await perAccount.limit(`${scope}:${accountKey}`);
    if (!result.success) {
      console.warn(`[rate-limit] blocked scope=${scope} by=account`);
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    return allowAfterFailure(scope, err);
  }
}
