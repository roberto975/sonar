import type { ReactNode } from "react";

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
 * company-active check lives. Sprint 1 adds the real navigation
 * (header, sidebar) here; for now we render children unwrapped.
 *
 * Chrome is intentionally minimal for now — Sprint 1 adds the real
 * navigation (header, sidebar). Returning the children unwrapped
 * keeps the route tree clean until then.
 */
export default async function AppLayout({
  children,
}: {
  children: ReactNode;
}) {
  await getCompanyContext();
  return <>{children}</>;
}
