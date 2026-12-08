/**
 * Sonar — auth event logger.
 *
 * One narrow channel for authentication events: login outcomes, logout,
 * session lifecycle. Callers reach the logger only via `authLog.event()`,
 * which constrains the payload per event kind through a discriminated
 * union. There is no escape hatch that accepts arbitrary fields — the
 * goal is that no accidental value (a raw email, a password fragment,
 * a SQL error containing user input) can ever land in a log line via
 * this module. Each switch branch below names exactly which fields are
 * forwarded; anything passed in via `as any` casts is silently dropped.
 *
 * Privacy anchors:
 *   - docs/ANONYMITY.md §3.7 (logging mínimo em rotas sensíveis).
 *   - docs/ANONYMITY.md §3.8.1 (login via SECURITY DEFINER): a defesa
 *     contra user enumeration depende de duas propriedades — timing
 *     constante (já implementada no banco) E mensagens indiferenciadas
 *     pro caller HTTP. Por isso `login_failure.reason` é registrada
 *     NO LOG (auditoria) mas NUNCA retornada pro chamador, que recebe
 *     sempre a mesma mensagem genérica de credenciais inválidas.
 *   - CLAUDE.md §7 (Logging): logger central filtra dados sensíveis.
 *
 * Destino: o logger central (src/lib/logger.ts) — stdout (Vercel) sempre,
 * + Better Stack quando configurado (decisão 2026-06-11; era a troca de
 * `emit` prevista desde o início — callsites e shape intactos).
 *
 * Naming: este módulo exporta `authLog`, deliberadamente distinto do
 * helper `auth()` do NextAuth v5 (que viverá em `src/auth.ts`, criado
 * no passo 3 da Sprint 0). Sem colisão, sem precisar aliasar imports.
 */

import type { UserRole } from "@/lib/auth/context";
import { dispatchAuditLine } from "@/lib/logger";

/** What a "Esqueci minha senha" request ended in (audit only; the
 *  browser always gets the same answer). */
export type PasswordResetOutcome =
  | "reset_link"
  | "first_access_link"
  | "not_eligible"
  | "throttled"
  | "failed";

export type LoginFailureReason =
  | "invalid_credentials"
  | "user_inactive"
  | "company_suspended";

type AuthEvent =
  | {
      type: "login_success";
      userId: string;
      role: UserRole;
      companyId: string | null;
    }
  | {
      type: "login_failure";
      emailRedacted: string;
      reason: LoginFailureReason;
    }
  | { type: "logout"; userId: string }
  | {
      type: "password_reset_requested";
      emailRedacted: string;
      outcome: PasswordResetOutcome;
    }
  | { type: "password_reset_completed"; userId: string }
  | { type: "session_expired"; userId: string }
  | {
      type: "session_revoked";
      userId: string;
      /**
       * Either a userId (admin who revoked, or the user themselves)
       * or a system identifier like "cron_cleanup" or
       * "company_suspended". Free-form by design.
       */
      revokedBy: string;
    };

export type AuthEventType = AuthEvent["type"];

type PayloadFor<T extends AuthEventType> = Omit<
  Extract<AuthEvent, { type: T }>,
  "type"
>;

/**
 * Redact an email for safe logging. "roberto@gmail.com" → "r***@gmail.com".
 *
 * Defensive on malformed input: returns "***" when `@` is missing, the
 * local part is empty, or the domain is empty. The logger must never
 * throw on raw user input — form-level validation lives elsewhere.
 */
export function redactEmail(email: string): string {
  const atIndex = email.indexOf("@");
  if (atIndex <= 0) return "***";
  const domain = email.slice(atIndex + 1);
  if (domain.length === 0) return "***";
  return `${email.charAt(0)}***@${domain}`;
}

type LogLevel = "info" | "warn" | "error";

function emit(
  entry: Record<string, string | number | boolean | null> & {
    level?: LogLevel;
    event: string;
  },
): void {
  const { level, event, ...fields } = entry;
  // Single point of fan-out: the central logger ships to stdout + the
  // external trail (Better Stack) — ANONYMITY.md §3.11 Mitigação 1.
  dispatchAuditLine("auth", event, level ?? "info", fields);
}

function event<T extends AuthEventType>(
  type: T,
  payload: PayloadFor<T>,
): void {
  // Each branch reasserts the payload as the variant matching the
  // case value. TS can't propagate the narrowing through a generic
  // (`PayloadFor<T>` stays opaque after `switch (type)`), so we route
  // via `unknown`. The invariant is enforced at the public signature:
  // callers can only reach a branch with a payload of the right shape.
  switch (type) {
    case "login_success": {
      const p = payload as unknown as PayloadFor<"login_success">;
      emit({
        event: type,
        userId: p.userId,
        role: p.role,
        companyId: p.companyId,
      });
      return;
    }
    case "login_failure": {
      const p = payload as unknown as PayloadFor<"login_failure">;
      emit({
        level: "warn",
        event: type,
        emailRedacted: p.emailRedacted,
        reason: p.reason,
      });
      return;
    }
    case "logout": {
      const p = payload as unknown as PayloadFor<"logout">;
      emit({ event: type, userId: p.userId });
      return;
    }
    case "password_reset_requested": {
      const p = payload as unknown as PayloadFor<"password_reset_requested">;
      emit({
        level: p.outcome === "failed" ? "warn" : "info",
        event: type,
        emailRedacted: p.emailRedacted,
        outcome: p.outcome,
      });
      return;
    }
    case "password_reset_completed": {
      const p = payload as unknown as PayloadFor<"password_reset_completed">;
      emit({ event: type, userId: p.userId });
      return;
    }
    case "session_expired": {
      const p = payload as unknown as PayloadFor<"session_expired">;
      emit({ event: type, userId: p.userId });
      return;
    }
    case "session_revoked": {
      const p = payload as unknown as PayloadFor<"session_revoked">;
      emit({
        event: type,
        userId: p.userId,
        revokedBy: p.revokedBy,
      });
      return;
    }
  }
}

export const authLog = { event };
