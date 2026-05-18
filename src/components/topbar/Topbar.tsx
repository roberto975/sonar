import { auth } from "@/auth";
import { getThemeCookie } from "@/lib/theme/cookie";

import { ThemeToggle } from "./ThemeToggle";
import { TopbarBrand } from "./TopbarBrand";
import { UserMenu } from "./UserMenu";

/**
 * Global authenticated top bar. Rendered by the `(app)` and `admin`
 * layouts (NOT the `(auth)` split-screen, NOT the public root).
 *
 * Reads the session via `auth()` directly rather than
 * `getCompanyContext()`, which only exposes role/companyId — the bar
 * also needs the display identity. This is free: the wrapping layout
 * already called `getCompanyContext()` (which calls `auth()`), and
 * Auth.js caches the session per request, so this is a warm hit.
 *
 * Layout mirrors the design system's `.topnav` (showcase lines
 * 130-137): sticky, translucent + blurred, a three-column grid
 * (brand | flexible center | actions). The center is an intentional
 * empty cell — placeholder for a future breadcrumb (out of scope
 * here, see ROADMAP).
 */
export async function Topbar() {
  const session = await auth();

  // Defensive: the (app)/admin layouts call getCompanyContext()
  // before rendering us, which throws without a session — so this
  // branch is unreachable in practice. Returning null rather than
  // throwing keeps a stray render from blanking the whole page.
  if (!session?.user) return null;

  // Brand → the role's home namespace. Members live in /dashboard;
  // admin/super_admin in /admin. This is the same role-routing the
  // proxy enforces (member blocked from /admin/*, admin promoted off
  // bare /dashboard) — the bar just links straight to the right one.
  const brandHref =
    session.user.role === "member" ? "/dashboard" : "/admin";

  // TODO(M0011): display session.user.name once find_user_for_login
  // returns it (Sprint 1 day 2 — coordinated with the
  // create_onboarding_token SECURITY DEFINER work + the auth-pipeline
  // changes; see TODO.md). The session carries no name in V1 JWT
  // mode, so we fall back to email until then.
  const displayName = session.user.email ?? "Conta";

  const theme = await getThemeCookie();

  return (
    <header className="topnav">
      <div className="topnav-inner">
        <TopbarBrand href={brandHref} />

        {/* Center — reserved for a future breadcrumb. */}
        <div />

        <div className="flex items-center gap-[var(--space-3)]">
          <ThemeToggle currentTheme={theme} />
          <UserMenu displayName={displayName} />
        </div>
      </div>
    </header>
  );
}
