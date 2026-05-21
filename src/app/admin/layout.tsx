import type { ReactNode } from "react";

import { AdminNav } from "@/components/admin/AdminNav";
import { AdminSidebarMobile } from "@/components/admin/AdminSidebarMobile";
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
 * Chrome: the global `<Topbar />` plus a persistent left sidebar
 * MENU (Sprint 1 dia 4 — COMMIT 1). On md+ the menu is a full-height
 * rail flush against the content (border-r + surface-card, sticky
 * below the 67px Topbar); below md it collapses into a hamburger
 * drawer (AdminSidebarMobile). Each page keeps its own inner
 * max-width/padding, so the menu shifts existing screens right
 * without reflowing their content.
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
      <Topbar />
      <div className="flex flex-1">
        {/* Full-height menu rail. self-start + fixed height stop it
            from stretching with the main column; sticky top-[67px]
            parks it just under the sticky Topbar as the page scrolls. */}
        <aside className="sticky top-[67px] hidden h-[calc(100dvh-67px)] w-[240px] shrink-0 self-start overflow-y-auto border-r border-border-subtle bg-surface-card md:block">
          <AdminNav homeHref={homeHref} />
        </aside>
        <main className="min-w-0 flex-1">
          <div className="px-6 pt-6 md:hidden">
            <AdminSidebarMobile homeHref={homeHref} />
          </div>
          {children}
        </main>
      </div>
    </>
  );
}
