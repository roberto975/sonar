import type { ReactNode } from "react";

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
 * Chrome: the global `<Topbar />` (Sprint 1). The brand link
 * inside it resolves to /admin for admin/super_admin from the
 * session role. Admin sidebar is out of scope (see ROADMAP).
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
      <main className="flex-1">{children}</main>
    </>
  );
}
