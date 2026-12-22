import { after } from "next/server";

import type { CronRejectionReason } from "@/lib/cron/authorization";

/**
 * Sonar — central audit logger. PRIVACY-CRITICAL (docs/ANONYMITY.md §3.7 +
 * §3.11 Mitigação 1; CLAUDE.md §2.3/§7).
 *
 * The single fan-out for the application's audit trail. Every line goes to
 * TWO places:
 *
 *   1. stdout (Vercel logs) — always, so platform logs keep working even
 *      with no external service configured.
 *   2. Better Stack (HTTP ingest) — when BETTER_STACK_SOURCE_TOKEN is set.
 *      This is the EXTERNAL, append-only trail of §3.11: events become
 *      tamper-evident the moment they leave our infrastructure. Absent
 *      token = shipping disabled (local dev), with a startup warning in
 *      production.
 *
 * Privacy invariants, enforced by construction:
 *   - Callers CANNOT pass free-form payloads. The only entry points are
 *     the typed methods on `audit` below (and authLog in
 *     src/lib/auth/events.ts, which routes through dispatchAuditLine).
 *     Each method names exactly which fields ship — the same no-escape-
 *     hatch design events.ts pioneered.
 *   - No method accepts answer content, comments, scores, evaluator
 *     identity on submission paths, or raw tokens. Buffer events carry
 *     cycle + row COUNTS only (§3.7: never identity + content together).
 *   - Transport truncates string values defensively (a bug upstream must
 *     not turn into a data dump downstream).
 *
 * Delivery: fire-and-forget via Next's `after()` (runs post-response, so
 * shipping latency never sits on the critical path — the evaluation submit
 * must not wait on an external HTTP call). Outside a request scope, falls back
 * to a detached promise. Shipping failures are logged and swallowed:
 * the audit trail is defense-in-depth, never an availability dependency.
 */

const INGEST_URL =
  process.env.BETTER_STACK_INGEST_URL ?? "https://in.logs.betterstack.com";
const SOURCE_TOKEN = process.env.BETTER_STACK_SOURCE_TOKEN;

if (!SOURCE_TOKEN && process.env.NODE_ENV === "production") {
  console.warn(
    "[audit] BETTER_STACK_SOURCE_TOKEN not set — external audit trail DISABLED.",
  );
}

type AuditLevel = "info" | "warn" | "error";

type AuditValue = string | number | boolean | null;

/** The daily cron's steps, in run order (src/app/api/cron/daily/route.ts),
 *  plus the single step of the 08:00 BRT cron
 *  (src/app/api/cron/feedback-reminders/route.ts). */
export type CronStep =
  | "close_cycles"
  | "closing_shuffle"
  | "reminders"
  | "close_notices"
  | "results"
  | "feedback_reminders";

/** Which scheduled route an event is about (vercel.json). */
export type CronRoute = "daily" | "feedback_reminders";

const MAX_STRING = 256;

/** Defensive copy: primitives only, strings truncated. */
function sanitize(fields: Record<string, AuditValue>): Record<string, AuditValue> {
  const out: Record<string, AuditValue> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] =
      typeof value === "string" && value.length > MAX_STRING
        ? `${value.slice(0, MAX_STRING)}…`
        : value;
  }
  return out;
}

/**
 * Low-level transport. NOT for general use — the typed `audit` methods
 * below and authLog (src/lib/auth/events.ts) are the only intended
 * callers; both constrain payloads per event kind.
 */
export function dispatchAuditLine(
  source: string,
  event: string,
  level: AuditLevel,
  fields: Record<string, AuditValue>,
): void {
  const line = {
    dt: new Date().toISOString(),
    level,
    message: `${source}.${event}`,
    source,
    event,
    ...sanitize(fields),
  };

  // Always: platform logs (Vercel) keep the local trail.
  console.log(JSON.stringify(line));

  if (!SOURCE_TOKEN) return;

  const ship = async () => {
    try {
      await fetch(INGEST_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SOURCE_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(line),
      });
    } catch (err) {
      // Never throw, never block: the external trail is defense-in-depth.
      console.error(
        "[audit] ship failed:",
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  try {
    // Post-response scheduling — zero latency on the critical path.
    after(ship);
  } catch {
    // Outside a request scope (e.g., scripts): detached fire-and-forget.
    void ship();
  }
}

/**
 * Typed audit events, by domain. Buffer events are the §3.11 core: every
 * application-side touch of `pending_submissions` leaves an external line.
 * (The remaining §3.11 gap — ad-hoc operator SQL — is documented there;
 * statement-level DB capture needs Neon's pgaudit arrangement.)
 */
export const audit = {
  /** A respondent's answers entered the buffer. Counts only — NEVER the
   *  evaluator, the evaluatee, scores or comments (§3.7/§3.9). */
  bufferWrite(p: { cycleId: string; rows: number }): void {
    dispatchAuditLine("buffer", "buffer_write", "info", p);
  },

  /** The closing shuffle drained the buffer (cron or admin close). */
  bufferDrain(p: {
    trigger: "cron" | "admin_close";
    evaluatees: number;
    rows: number;
    omitted: number;
    metaWritten: number;
  }): void {
    dispatchAuditLine("buffer", "buffer_drain", "info", p);
  },

  /** An admin closed a cycle ahead of the deadline. */
  cycleClosed(p: { cycleId: string; adminUserId: string }): void {
    dispatchAuditLine("cycle", "cycle_closed_manually", "info", p);
  },

  /** A person's login e-mail was changed. Only the super_admin can do it
   *  (a company admin cannot: the e-mail is where a password reset goes).
   *  Ids only, never the old or the new address. */
  memberEmailChanged(p: { actorUserId: string; targetUserId: string }): void {
    dispatchAuditLine("account", "member_email_changed", "warn", p);
  },

  /** A member became an admin of their company (board request 21/12/2026).
   *  Only the super_admin can do it: an admin reads the company's reports,
   *  so each grant has to be answerable. Ids only. */
  adminGranted(p: {
    actorUserId: string;
    targetUserId: string;
    companyId: string;
  }): void {
    dispatchAuditLine("account", "admin_granted", "warn", p);
  },

  /** The rate limiter could not answer and the request went through
   *  (fail-open, src/lib/security/rate-limit.ts): the brute-force brake is
   *  off for that scope while this keeps appearing. `not_configured` = the
   *  deployment has no Upstash credentials. Scope plus the error's name and
   *  code only: the limiter's keys hold the client IP and, on login, the
   *  e-mail, and they never reach the trail. */
  rateLimitUnavailable(p: {
    scope: string;
    reason: "not_configured" | "check_failed";
    errorName: string | null;
    errorCode: string | null;
  }): void {
    dispatchAuditLine("security", "rate_limit_unavailable", "error", p);
  },

  /** The daily cron ran (lifecycle + shuffle + reminders), counts only.
   *  `cyclesClosed` = cycles whose response window had ended (0 on most
   *  days); with it, a cycle still open after its deadline points at a
   *  run that did not happen rather than one that skipped the cycle.
   *  null = cycle_run_daily replied in an unexpected shape. */
  cronRun(p: {
    cyclesClosed: number | null;
    shuffled: number;
    omitted: number;
    evaluatees: number;
    metaWritten: number;
    remindersSent: number;
    remindersFailed: number;
  }): void {
    dispatchAuditLine("cron", "daily_run", "info", p);
  },

  /** A cron route refused a request (401). The route and the reason only,
   *  never the received header or the secret. A missing CRON_SECRET is an
   *  error: no scheduled run can succeed until the deployment has it. */
  cronRejected(p: { route: CronRoute; reason: CronRejectionReason }): void {
    const level = p.reason === "secret_not_configured" ? "error" : "warn";
    dispatchAuditLine("cron", "request_rejected", level, p);
  },

  /** The 08:00 BRT cron ran (board request 21/12/2026): feedback owners
   *  with someone still to release were reminded, on the three days before
   *  a cycle's release date. `cycles` = cycles reminded in this run (0 on
   *  most days). Counts only, never recipients. */
  feedbackRemindersRun(p: {
    cycles: number;
    sent: number;
    failed: number;
  }): void {
    dispatchAuditLine("cron", "feedback_reminders_run", "info", p);
  },

  /** A step of the daily cron threw. The error's name and code only
   *  (src/lib/error-summary.ts): messages can carry query parameters, such
   *  as comments in a failed shuffle insert. `fatal` = the run stopped
   *  there and answered 500; reminders and results failing do not stop it. */
  cronStepFailed(p: {
    step: CronStep;
    errorName: string;
    errorCode: string | null;
    fatal: boolean;
  }): void {
    dispatchAuditLine("cron", "step_failed", "error", p);
  },

  /** The cycle-results email batch went out to a cycle's evaluatees
   *  (PRODUCT §3.10; M0035 idempotency). Counts only — recipients never
   *  appear in the trail. */
  resultsDispatched(p: {
    trigger: "cron" | "admin_close";
    cycles: number;
    sent: number;
    failed: number;
  }): void {
    dispatchAuditLine("cycle", "results_dispatched", "info", p);
  },

  /** The close notice (cycle closed, result on DD/MM) went to a cycle's
   *  evaluatees (M0041). Counts only, never recipients. */
  closeNoticesDispatched(p: {
    trigger: "cron" | "admin_close";
    cycles: number;
    sent: number;
    failed: number;
  }): void {
    dispatchAuditLine("cycle", "close_notices_dispatched", "info", p);
  },

  /** A feedback owner released a report to its evaluatee before the cycle's
   *  date (report_releases, M0047; docs/ANONYMITY.md §3.15). Who released
   *  whose report in which cycle. `hasReport` false = there was no quorum
   *  and what was released is the notice that there is no report.
   *  `emailSent` false = the release stands and the e-mail did not go out.
   *  Nothing about answers. */
  reportReleasedEarly(p: {
    cycleId: string;
    evaluateeId: string;
    releasedByUserId: string;
    releasedByRole: string;
    hasReport: boolean;
    emailSent: boolean;
  }): void {
    dispatchAuditLine("report", "report_released_early", "info", p);
  },

  /** Someone downloaded a report artifact. Legitimate-access trail —
   *  aggregated, post-grouping content only, but WHO pulled WHAT is
   *  exactly what an auditor asks first. */
  reportExport(p: {
    kind: "report_pdf" | "final_scores_xlsx";
    cycleId: string;
    /** Present for per-evaluatee artifacts (absent for cycle-wide xlsx). */
    evaluateeId?: string;
    requestedByUserId: string;
    requestedByRole: string;
  }): void {
    dispatchAuditLine("report", "report_export", "info", {
      kind: p.kind,
      cycleId: p.cycleId,
      evaluateeId: p.evaluateeId ?? null,
      requestedByUserId: p.requestedByUserId,
      requestedByRole: p.requestedByRole,
    });
  },
};
