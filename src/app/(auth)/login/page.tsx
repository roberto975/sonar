import { redirect } from "next/navigation";
import { Suspense } from "react";

import { auth } from "@/auth";

import { LoginContent } from "./LoginContent";

/**
 * Sonar — /login route (Server Component wrapper).
 *
 * Two jobs, both server-side:
 *
 *   1. Bounce already-authenticated users away from the login form.
 *      Without this, a logged-in user who opens /login sees the
 *      form and can authenticate as a DIFFERENT account — the
 *      session cookie is silently overwritten with no logout event
 *      between the two sessions (a UX trap and a forensic blind
 *      spot). This is decided HERE, not in the proxy: the proxy
 *      owns the identity gate (authenticated?) and the policy gate
 *      (role allowed in this namespace?); "an authenticated user
 *      should not see /login" is a property of this route. Role
 *      destination mirrors RootPage / the proxy: member →
 *      /dashboard, admin|super_admin → /admin.
 *
 *   2. Wrap the client form in Suspense. `LoginContent` uses
 *      `useSearchParams()` / `useRouter()`, which bail out of
 *      static prerender; Next 15+ requires them under an explicit
 *      Suspense boundary. `fallback={null}` only blanks the form
 *      column for the few frames of hydration — the canvas +
 *      wordmark (left panel, in (auth)/layout.tsx) sit outside this
 *      boundary and keep animating, so a skeleton would add
 *      complexity with no visible benefit on a surface that
 *      hydrates in <200ms.
 *
 * `auth()` here runs on a real request, so the session/role is
 * reliably available (unlike inside loginAction — see the proxy
 * comment in src/proxy.ts).
 */
export default async function LoginPage() {
  const session = await auth();

  if (session?.user) {
    redirect(session.user.role === "member" ? "/dashboard" : "/admin");
  }

  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
