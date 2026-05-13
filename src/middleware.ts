/**
 * Sonar — request middleware (identity gate).
 *
 * This is the FIRST gate every request to a protected page passes
 * through. The middleware / layout split is deliberate:
 *
 *   - Middleware (THIS file): identity. Does the request carry a
 *     valid session? Is the user themselves active? Is the user
 *     allowed in this path's namespace by role?
 *
 *   - Layout (passo 6 — `(admin)/layout.tsx` and friends): policy.
 *     Is the user's company active? Is the cycle in a state that
 *     admits this action? Per-record permissions, validations, etc.
 *
 * Identity is cheap (cookie + decoded session). Policy is
 * domain-specific and often needs a fresh DB read; putting it in
 * the layout means the rule lives where the data is fetched anyway,
 * and a freshly-suspended company reflects on the next navigation
 * rather than waiting for the cookie's session to expire.
 *
 * Where the boundaries land in code today:
 *
 *   - `session.user.isActive` is identity-level → checked here.
 *   - `company.is_active` is policy-level → checked in the admin
 *     layout via `assertCompanyActive(companyId)`
 *     (src/lib/auth/context.ts, currently a stub — landing in passo 6).
 *
 * `/api/*` is NOT covered by this middleware (see the matcher
 * below). Each API handler that needs authentication calls
 * `await auth()` itself, because APIs commonly have custom
 * validation needs (webhooks, signatures, optional auth) that a
 * single middleware can't express uniformly. This convention is
 * documented in CLAUDE.md §7 (React / Next).
 *
 * Runtime: Node.js, not Edge. Reason: `auth()` here resolves the
 * session by calling the adapter's `getSessionAndUser`, which goes
 * through `dbPublic`. `src/db/index.ts` imports `ws` (Node-only) to
 * polyfill WebSocket for the Neon serverless Pool — that import
 * fails to bundle in the Edge runtime. The fix is one line below.
 * If we ever migrate to JWT session strategy (Plano B in TODO.md),
 * the adapter call disappears, the WS dependency goes with it, and
 * this file can move back to the Edge default to save cold-start
 * latency. Tracked in TODO.md.
 */

import { NextResponse } from "next/server";

import { auth } from "@/auth";

export const runtime = "nodejs";

export default auth((req) => {
  const { nextUrl } = req;
  const session = req.auth;

  // 1) No session at all → /login, preserving the original target
  //    so the user lands back where they tried to go after
  //    authenticating.
  if (!session?.user) {
    const loginUrl = new URL("/login", nextUrl.origin);
    loginUrl.searchParams.set("from", nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 2) User deactivated mid-session → /login with a reason flag.
  //    Passo 7 (the /login page) reads `?error=` and shows a
  //    specific message for `user_inactive` and `company_suspended`
  //    so the user knows who to contact, but KEEPS the generic
  //    message for `invalid_credentials` per the M0007 contract
  //    (no field-level enumeration leakage on login). There is no
  //    "limited mode" in V1; deactivated users are effectively
  //    logged out.
  if (!session.user.isActive) {
    const loginUrl = new URL("/login", nextUrl.origin);
    loginUrl.searchParams.set("error", "user_inactive");
    return NextResponse.redirect(loginUrl);
  }

  // 3) Admin-only path namespace. Members navigating to `/admin/*`
  //    get bounced to `/dashboard` with a reason flag so the
  //    redirect isn't silently confusing. super_admin and admin
  //    pass through this branch.
  if (nextUrl.pathname.startsWith("/admin")) {
    if (session.user.role === "member") {
      const dashboardUrl = new URL("/dashboard", nextUrl.origin);
      dashboardUrl.searchParams.set("error", "admin_only");
      return NextResponse.redirect(dashboardUrl);
    }
    // super_admin and admin pass through.
  }

  // `company.is_active` is intentionally NOT checked here — that
  // lives in `(admin)/layout.tsx` via `assertCompanyActive()` so
  // the policy stays fresh on every navigation and members keep
  // access on suspended companies (PRODUCT.md §3.8).
  return NextResponse.next();
});

export const config = {
  matcher: [
    // Match every path EXCEPT API routes, Next.js internals, the
    // favicon, and `/login` itself. Routes added in later sprints
    // that should bypass identity gating need to be added here:
    //   - `/onboarding` (Sprint 2): new users finish signup before
    //     they have a session.
    //   - `/` (Sprint 4): public landing page; currently protected
    //     and redirects to /login, but once the landing exists it
    //     should be public.
    "/((?!api|_next/static|_next/image|favicon.ico|login).*)",
  ],
};
