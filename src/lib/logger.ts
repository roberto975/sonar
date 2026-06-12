import { after } from "next/server";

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
 * shipping latency never sits on the critical path — submitResponses must
 * not wait on an external HTTP call). Outside a request scope, falls back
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

  /** The daily cron ran (lifecycle + shuffle + reminders), counts only. */
  cronRun(p: {
    shuffled: number;
    omitted: number;
    evaluatees: number;
    metaWritten: number;
    remindersSent: number;
    remindersFailed: number;
  }): void {
    dispatchAuditLine("cron", "daily_run", "info", p);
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
