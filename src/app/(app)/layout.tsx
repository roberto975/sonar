import type { ReactNode } from "react";

import { Topbar } from "@/components/topbar/Topbar";
import { getCompanyContext } from "@/lib/auth/context";

/**
 * Authenticated app shell for non-admin routes (dashboard, evaluate,
 * personal report).
 *
 * The proxy (src/proxy.ts) has already redirected unauthenticated
 * requests to /login and deactivated users to
 * /login?error=user_inactive before this layout renders. We still
 * call `getCompanyContext()` here as defense in depth: if a future
 * matcher exclusion bypasses the proxy, the layout still throws on
 * a missing session instead of silently rendering an
 * unauthenticated tree. Calling it also primes Auth.js's
 * per-request session cache so nested server components that read
 * the session hit a warm path.
 *
 * `assertCompanyActive()` is intentionally NOT called here. Per
 * PRODUCT.md §3.8 members keep access to in-flight cycles even when
 * their company is suspended; this layout is the path for that
 * access. The admin layout (src/app/admin/layout.tsx) is where the
 * company-active check lives.
 *
 * Chrome: the global `<Topbar />` (Sprint 1). Sidebar/breadcrumbs
 * are out of scope (see ROADMAP). The brand link inside the bar
 * resolves to /dashboard for members from the session role.
 */
export default async function AppLayout({
  children,
}: {
  children: ReactNode;
}) {
  await getCompanyContext();
  return (
    <>
      <Topbar />
      <main className="flex-1">{children}</main>
    </>
  );
}
