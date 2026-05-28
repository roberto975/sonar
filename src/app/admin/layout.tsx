import type { ReactNode } from "react";

import { AdminNav } from "@/components/admin/AdminNav";
import { AdminSidebarMobile } from "@/components/admin/AdminSidebarMobile";
import { TopProgressBar } from "@/components/TopProgressBar";
import { Topbar } from "@/components/topbar/Topbar";
import {
  assertCompanyActive,
  getCompanyContext,
} from "@/lib/auth/context";

/**
 * Authenticated admin shell.
 *
 * By the time this layout renders, the proxy has already
 * confirmed: there is a session, the user is active, and the user
 * is NOT a member (members on `/admin/*` get bounced to
 * /dashboard?error=admin_only). What the proxy did NOT check is
 * whether the user's company is active — that check requires a
 * fresh DB read and lives here so a freshly-suspended company
 * reflects on the next navigation.
 *
 * `assertCompanyActive(ctx)` handles the policy:
 *   - super_admin: companyId is null → bypass (transversal access).
 *   - admin: reads `companies.is_active` for their company. If
 *     suspended, redirects to /login?error=company_suspended (same
 *     reason-flag pattern as the proxy).
 *
 * The helper takes the full `ctx` (not a bare companyId) so that
 * the company being checked is structurally tied to the caller's
 * role and tenant — no possible mismatch between argument and the
 * RLS context the query runs under.
 *
 * Chrome: the global `<Topbar />` (already glass — surface-translucent
 * + backdrop-blur) plus a COLLAPSIBLE GLASS rail. On md+ the rail is a
 * fixed 64px strip of icons that expands to 240px on hover/focus
 * (animated width), OVERLAYING the content rather than pushing it — so
 * there's no layout reflow AND the rail's backdrop-blur frosts the
 * content beneath it when expanded (real glass, not just a tint). The
 * main column reserves the 64px collapsed width via padding. Below md
 * the rail is hidden and a hamburger drawer (AdminSidebarMobile) takes
 * over — touch has no hover, so the drawer stays.
 *
 * "Home" target is role-derived here (the menu is a client component,
 * so the role is resolved server-side and handed down): admin/
 * super_admin → /admin, member → /dashboard. In practice this layout
 * only renders for non-members (the proxy bounces members off
 * /admin/*), but the link stays correct by construction.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await getCompanyContext();
  await assertCompanyActive(ctx);

  const homeHref = ctx.role === "member" ? "/dashboard" : "/admin";

  return (
    <>
      <TopProgressBar />
      <Topbar />
      {/* Collapsible glass rail (md+). Fixed below the 67px Topbar,
          full height. w-16 collapsed → w-60 on hover/focus-within, with
          a width transition; it overlays the content (z-40, fixed) so
          expanding never reflows the page. Translucent + backdrop-blur
          (matching the Topbar) so the expanded rail frosts the content
          underneath. `group/sidebar` drives the label fade-in. */}
      <aside
        className="group/sidebar fixed bottom-0 left-0 top-[67px] z-40 hidden w-16 overflow-hidden border-r border-border-subtle transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:w-60 focus-within:w-60 md:block"
        style={{
          background: "var(--surface-translucent)",
          backdropFilter: "saturate(140%) blur(14px)",
          WebkitBackdropFilter: "saturate(140%) blur(14px)",
        }}
      >
        <AdminNav homeHref={homeHref} collapsible />
      </aside>
      <main className="min-w-0 md:pl-16">
        <div className="px-6 pt-6 md:hidden">
          <AdminSidebarMobile homeHref={homeHref} />
        </div>
        {children}
      </main>
    </>
  );
}
