import { createHash } from "node:crypto";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { headers } from "next/headers";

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
 * What is logged: scope + decision only — never passwords, never tokens,
 * never full identifiers (CLAUDE.md §7 logging rules).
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
  if (!perSource || !perTarget) return { ok: true };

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
    console.error("[rate-limit] check failed, allowing request:", err);
    return { ok: true };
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
  if (!perAccount) return { ok: true };
  const accountKey = createHash("sha256").update(account).digest("hex");
  try {
    const result = await perAccount.limit(`${scope}:${accountKey}`);
    if (!result.success) {
      console.warn(`[rate-limit] blocked scope=${scope} by=account`);
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    console.error("[rate-limit] account check failed, allowing request:", err);
    return { ok: true };
  }
}
