/**
 * Sonar — request proxy (identity gate).
 *
 * (Next.js 16 renamed the `middleware.ts` file convention to
 * `proxy.ts` to disambiguate from Express-style middleware. The
 * concept is the same; only the file/function name changed. See
 * https://nextjs.org/docs/messages/middleware-to-proxy.)
 *
 * This is the FIRST gate every request to a protected page passes
 * through. The proxy / layout split is deliberate:
 *
 *   - Proxy (THIS file): identity. Does the request carry a valid
 *     session? Is the user themselves active? Is the user allowed
 *     in this path's namespace by role?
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
 *     layout via `assertCompanyActive(ctx)`.
 *
 * `/api/*` is NOT covered by this proxy (see the matcher below).
 * Each API handler that needs authentication calls `await auth()`
 * itself, because APIs commonly have custom validation needs
 * (webhooks, signatures, optional auth) that a single proxy can't
 * express uniformly. This convention is documented in CLAUDE.md
 * §7 (React / Next).
 *
 * Runtime: Node.js by default in Next 16+ (it was an explicit
 * `runtime` config in Next 15 middleware; the Proxy file convention
 * no longer accepts route segment config — Node is the only valid
 * runtime, set automatically). Suits us either way: importing
 * `@/auth` pulls `@/db`, which eager-imports `ws` to polyfill the
 * Neon WebSocket Pool — Node-only.
 */

import { NextResponse } from "next/server";

import { auth } from "@/auth";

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
  //    logged out. Under JWT strategy the token carries the flag as
  //    it was at login, so what really ends a deactivated user's
  //    session is the account check in the `jwt` callback
  //    (src/lib/auth/session-policy.ts): within minutes the session
  //    is gone and rule 1 above sends them to /login. This branch
  //    stays as the guard for the database-session path.
  if (!session.user.isActive) {
    const loginUrl = new URL("/login", nextUrl.origin);
    loginUrl.searchParams.set("error", "user_inactive");
    return NextResponse.redirect(loginUrl);
  }

  // 3) Role-based namespace routing — two symmetric rules:
  //
  //    a. member in /admin/* → /dashboard?error=admin_only. The
  //       reason flag keeps the bounce from being silently
  //       confusing. super_admin and admin pass through.
  //
  //    b. admin|super_admin on EXACTLY /dashboard → /admin. This
  //       promotes admins who land on /dashboard via the login
  //       default: loginAction returns "/dashboard" when no
  //       safeFrom was provided, because the role is not reliably
  //       known inside the server action (Auth.js v5: signIn does
  //       not return the role and the freshly-set session cookie is
  //       not readable by auth() in the same request). The proxy is
  //       therefore the single source of truth for role-routing —
  //       the same place rule (a) already lives.
  //
  //    Deep-links are preserved by the exact-path check: an admin
  //    whose session expired on /admin/colaboradores is sent to
  //    /login?from=/admin/colaboradores by the auth check above;
  //    after login safeFrom = /admin/colaboradores (not the
  //    /dashboard default), so it never hits rule (b). The match is
  //    `=== "/dashboard"` (not startsWith) so any future
  //    /dashboard/* an admin legitimately deep-links to is honored.
  if (nextUrl.pathname.startsWith("/admin")) {
    if (session.user.role === "member") {
      const dashboardUrl = new URL("/dashboard", nextUrl.origin);
      dashboardUrl.searchParams.set("error", "admin_only");
      return NextResponse.redirect(dashboardUrl);
    }
    // super_admin and admin pass through.
  }

  if (
    nextUrl.pathname === "/dashboard" &&
    (session.user.role === "admin" || session.user.role === "super_admin")
  ) {
    // The flash goes along: an admin who just sent an evaluation lands on
    // /dashboard?flash=avaliacao-enviada and must see the confirmation on
    // /admin (review of 09/12/2026: it was dropped here).
    const adminUrl = new URL("/admin", nextUrl.origin);
    const flash = nextUrl.searchParams.get("flash");
    if (flash) adminUrl.searchParams.set("flash", flash);
    return NextResponse.redirect(adminUrl);
  }

  // `company.is_active` is intentionally NOT checked here — that
  // lives in `(admin)/layout.tsx` via `assertCompanyActive()` so
  // the policy stays fresh on every navigation and members keep
  // access on suspended companies (PRODUCT.md §3.8).
  return NextResponse.next();
});

/**
 * Matcher exclusions:
 *
 * - api/*: handled by Next.js route handlers, auth applied per-route
 * - _next/static/*, _next/image/*, _next/data/*: framework internals
 *   (assets, optimized images, RSC payloads) — must be served without
 *   auth gate
 * - login, onboarding: the two pre-auth landing surfaces. The member
 *   arrives WITHOUT a session and cannot have one yet; each verifies
 *   identity by its own mechanism instead of the session gate —
 *   /login by credentials, /onboarding by the emailed one-time token
 *   (consumed via the SECURITY DEFINER consume_onboarding_token).
 *   Gating /onboarding would send the member to /login, where they
 *   cannot authenticate (no password set yet) — the whole onboarding
 *   flow would dead-end. Surfaced by the Gate M0012-app A smoke.
 * - Metadata file conventions (Next App Router): favicon.ico, icon.svg,
 *   apple-icon.*, opengraph-image.*, twitter-image.*, sitemap.xml,
 *   robots.txt, manifest.* — these are static assets resolved by Next
 *   from src/app/ via filesystem convention; auth gate would redirect
 *   them to /login and break browser/SEO consumers (favicon, social
 *   share, search indexing). This is the bug fixed here: the matcher
 *   listed only favicon.ico, so when 5d88112 migrated to icon.svg the
 *   browser's icon request was redirected to /login (HTML, not SVG)
 *   and the default favicon showed in production.
 *
 * IMPORTANT: this is an EXPLICIT allowlist of exceptions, not a
 * pattern-based "skip files with extensions". Future routes that
 * legitimately need auth + return non-HTML content (e.g., an
 * authenticated /relatorio/[id].pdf in a later sprint) MUST NOT be
 * added here — they are authenticated routes that happen to serve a
 * file. The dots are regex-escaped (\\. in source → \. in the string
 * → literal dot) so `icon\.svg` cannot also match `iconXsvg`.
 *
 * Adding new metadata conventions (e.g., apple-touch-icon.png in
 * Sprint 4): add to the matcher AND update this comment.
 *
 * Public-by-design page routes (Sprint 4 landing):
 *   - `/` — the landing page. Excluded via the `.+` quantifier (the
 *     group must match at least one character after the slash, so the
 *     bare root never enters the proxy). The page itself still calls
 *     `auth()` to bounce authenticated users to their namespace —
 *     identical to what RootPage always did — so the only behavior
 *     change is that ANONYMOUS visitors now get the landing instead
 *     of a /login redirect.
 *   - `esqueci-senha`, `redefinir-senha` — the "Esqueci minha senha"
 *     request and the page its e-mailed link opens (PR 17). Pre-auth by
 *     nature, like `login` and `onboarding`; each page bounces a
 *     logged-in user itself.
 *   - `docs` — the transparency explainers (/docs/anonimato,
 *     /docs/comments-risk, /docs/uso-administrativo). They are static
 *     trust/SEO pages with no session dependency, summarizing public
 *     repository documents; the landing footer links to them, and
 *     gating them behind /login defeated their purpose (the
 *     anonimato page carried a TODO for exactly this move).
 */
export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|_next/data|favicon\\.ico|icon\\.svg|icon\\.png|icon\\.jpg|icon\\.jpeg|apple-icon\\.png|apple-icon\\.jpg|apple-icon\\.jpeg|opengraph-image\\.png|opengraph-image\\.jpg|opengraph-image\\.jpeg|twitter-image\\.png|twitter-image\\.jpg|twitter-image\\.jpeg|sitemap\\.xml|robots\\.txt|manifest\\.json|manifest\\.webmanifest|login|onboarding|esqueci-senha|redefinir-senha|docs).+)",
  ],
};
