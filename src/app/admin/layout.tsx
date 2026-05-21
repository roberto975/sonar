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
 * (Sprint 1 dia 4 — COMMIT 1). The sidebar is the design-system
 * showcase `.sidebar` card (AdminNav), rendered as a fixed-width
 * aside on md+ and as a hamburger drawer (AdminSidebarMobile) below
 * md. Each page keeps its own inner max-width/padding, so adding the
 * sidebar shifts existing screens right without reflowing their
 * content. The Topbar's brand link still resolves to /admin.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await getCompanyContext();
  await assertCompanyActive(ctx);
  return (
    <>
      <Topbar />
      <div className="flex flex-1">
        <aside className="hidden shrink-0 p-6 md:block">
          <div className="sticky top-6 w-[220px]">
            <AdminNav />
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <div className="px-6 pt-6 md:hidden">
            <AdminSidebarMobile />
          </div>
          {children}
        </main>
      </div>
    </>
  );
}
