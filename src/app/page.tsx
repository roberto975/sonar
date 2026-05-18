import { redirect } from "next/navigation";

import { auth } from "@/auth";

/**
 * Root route is a server-side router, not a rendered page.
 *   - No session                 → /login
 *   - member                     → /dashboard
 *   - admin | super_admin        → /admin
 *
 * Role-aware so admins reaching / directly land on their home
 * namespace with no extra hop — same role-routing the proxy
 * enforces (src/proxy.ts rule 3). Here `auth()` runs on a real
 * request so the session/role is reliably available (unlike inside
 * loginAction — see the proxy comment).
 *
 * The proxy (src/proxy.ts) already redirects unauthenticated
 * requests to /login for protected routes, but a user reaching
 * / directly (typed URL, bookmark, search-engine result) still
 * needs explicit handling here — `/` is intentionally outside
 * the proxy's matcher because it isn't a "protected" path; it's
 * the entry point. This file never renders any HTML; it always
 * throws a NEXT_REDIRECT signal.
 *
 * Future: if a public landing page eventually moves onto
 * usesonar.com.br (root domain), this file stays as the
 * app.usesonar.com.br subdomain entry. The marketing surface
 * lives elsewhere.
 */
export default async function RootPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  if (session.user.role === "member") {
    redirect("/dashboard");
  }

  redirect("/admin");
}
