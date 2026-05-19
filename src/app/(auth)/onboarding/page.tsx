import { redirect } from "next/navigation";
import { Suspense } from "react";

import { auth } from "@/auth";

import { OnboardingContent } from "./OnboardingContent";

/**
 * Sonar — /onboarding route (Server Component wrapper). Lives in the
 * (auth) route group so it inherits the exact split-screen identity
 * surface from (auth)/layout.tsx (canvas + wordmark + surface-card
 * panel) with zero duplication — same as /login. This file renders
 * ONLY the right-panel content.
 *
 * Two server-side jobs, mirroring (auth)/login/page.tsx:
 *
 *   1. Bounce already-authenticated users away. A logged-in member
 *      who clicks a stale invite link should not be setting a
 *      password — same trap as /login (silent session swap). Role
 *      destination matches RootPage / the proxy.
 *
 *   2. Validate the token SHAPE before showing the form (64 hex
 *      chars — what generateOnboardingToken emits). A missing or
 *      malformed token (truncated/garbled paste) gets the generic
 *      "invalid link" panel without a wasted server action. NOTE:
 *      shape ≠ validity — a well-formed but unknown/expired/used
 *      token still reaches the form and is rejected generically by
 *      consume_onboarding_token (the COMMENT contract: never reveal
 *      which reason — privacy + enumeration).
 *
 * Suspense: kept for structural parallelism with /login.
 * OnboardingContent does not use useSearchParams (token arrives as a
 * prop), so it is not strictly required, but the cost is nil and the
 * two pre-auth pages stay symmetric.
 */
const TOKEN_RE = /^[0-9a-f]{64}$/;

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
        <h2
          className="font-semibold text-text-primary"
          style={{ fontSize: "var(--text-lg)" }}
        >
          Link inválido
        </h2>
        <p
          className="text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Este link de onboarding está quebrado ou incompleto.
          Verifique se copiou o link inteiro do e-mail, ou peça para
          o administrador reenviar.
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
