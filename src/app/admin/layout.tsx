import type { ReactNode } from "react";

import {
  assertCompanyActive,
  getCompanyContext,
} from "@/lib/auth/context";

/**
 * Authenticated admin shell.
 *
 * By the time this layout renders, the middleware has already
 * confirmed: there is a session, the user is active, and the user
 * is NOT a member (members on `/admin/*` get bounced to
 * /dashboard?error=admin_only). What the middleware did NOT check
 * is whether the user's company is active — that check requires
 * a fresh DB read and lives here so a freshly-suspended company
 * reflects on the next navigation.
 *
 * `assertCompanyActive(ctx)` handles the policy:
 *   - super_admin: companyId is null → bypass (transversal access).
 *   - admin: reads `companies.is_active` for their company. If
 *     suspended, redirects to /login?error=company_suspended (same
 *     reason-flag pattern as the middleware).
 *
 * The helper takes the full `ctx` (not a bare companyId) so that
 * the company being checked is structurally tied to the caller's
 * role and tenant — no possible mismatch between argument and the
 * RLS context the query runs under.
 *
 * Chrome is intentionally minimal — Sprint 1 adds the admin
 * sidebar / header layout from the design system showcase.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await getCompanyContext();
  await assertCompanyActive(ctx);
  return <>{children}</>;
}
