import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { auth } from "@/auth";
import { dbPublic } from "@/db";

import { OnboardingContent } from "./OnboardingContent";

/**
 * Sonar — /onboarding route (Server Component wrapper). Lives in the
 * (auth) route group so it inherits the exact split-screen identity
 * surface from (auth)/layout.tsx (canvas + wordmark + surface-card
 * panel) with zero duplication — same as /login. This file renders
 * ONLY the right-panel content.
 *
 * Three server-side jobs:
 *
 *   1. Bounce already-authenticated users away. A logged-in member
 *      who clicks a stale invite link should not be setting a
 *      password — same trap as /login (silent session swap). Role
 *      destination matches RootPage / the proxy.
 *
 *   2. Validate the token SHAPE (64 hex chars — what
 *      generateOnboardingToken emits). A missing or malformed token
 *      (truncated/garbled paste) gets the "broken link" panel without
 *      touching the database.
 *
 *   3. Validate the token STATE via peek_onboarding_token (M0036 —
 *      smoke-test finding 2026-06-12: the form used to render blind
 *      and only fail after the member typed a password). The peek is
 *      the read-only 5th SECURITY DEFINER door (ANONYMITY.md §3.8.1):
 *      boolean-only, so the page learns "usable or not" but never
 *      WHY — expired, consumed and never-existed all collapse into
 *      one panel (anti-enumeration, same contract as consume).
 *      Read-only matters: mail scanners prefetch GET links, so
 *      rendering must never consume. UX-only: consume at submit
 *      remains the single authority.
 *
 * Suspense: kept for structural parallelism with /login.
 * OnboardingContent does not use useSearchParams (token arrives as a
 * prop), so it is not strictly required, but the cost is nil and the
 * two pre-auth pages stay symmetric.
 */
const TOKEN_RE = /^[0-9a-f]{64}$/;

/**
 * FAIL OPEN on errors: a DB hiccup must not turn a healthy link into
 * a scary "invalid" panel — worst case we degrade to the pre-M0036
 * behavior (form renders, consume decides at submit).
 */
async function isTokenUsable(token: string): Promise<boolean> {
  try {
    const result = await dbPublic.execute(
      sql`SELECT peek_onboarding_token(${token}) AS usable`,
    );
    const row = result.rows[0] as { usable: boolean } | undefined;
    return row?.usable !== false;
  } catch (err) {
    // Never the raw token in logs (TODO.md invariant).
    console.error("[onboarding] peek exception:", err);
    return true;
  }
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "member" ? "/dashboard" : "/admin");
  }

  const { token } = await searchParams;

  if (!token || !TOKEN_RE.test(token)) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-text-primary">
          Link inválido
        </h2>
        <p className="text-sm text-text-secondary">
          Este link de onboarding está quebrado ou incompleto.
          Verifique se copiou o link inteiro do e-mail, ou peça para
          o administrador reenviar.
        </p>
      </div>
    );
  }

  if (!(await isTokenUsable(token))) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-text-primary">
          Este link não é mais válido
        </h2>
        <p className="text-sm text-text-secondary">
          Ele pode ter expirado ou já ter sido usado. Peça para o
          administrador reenviar o convite — o link mais recente
          substitui os anteriores.
        </p>
        <p className="text-sm text-text-secondary">
          Já definiu sua senha?{" "}
          <Link
            href="/login"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            Entre por aqui
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <Suspense fallback={null}>
      <OnboardingContent token={token} />
    </Suspense>
  );
}
