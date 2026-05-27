import "server-only";

import { cookies } from "next/headers";

import type { CompanyContext } from "./context";

/**
 * Super_admin's in-view company selection — persisted in an HttpOnly
 * cookie instead of `?empresa=<uuid>` in the URL. Two reasons:
 *
 *   1. The UUID is a database primary key. Anything in the URL leaks
 *      via browser history, referer headers, screen-shares, server
 *      access logs and third-party analytics. RLS already gates access
 *      so this is hygiene, not access control — aligned with the
 *      anonimato auditável posture in docs/ANONYMITY.md.
 *   2. The selection naturally persists across admin nav clicks. Old
 *      flow lost it when AdminNav used a plain <Link> without
 *      preserving the querystring; with the cookie there's nothing to
 *      preserve.
 *
 * HttpOnly (unlike sonar_theme): nothing client-side needs to read
 * it. The server renders the <select>'s `selected` value, so the
 * cookie is invisible to JS — one less surface to worry about.
 *
 * Validation is decoupled from reading: callers do `await
 * readAdminCompanyCookie()` then pass the value into the pure
 * `resolveAdminCompany(ctx, companies, cookieValue)`. Splitting them
 * keeps the resolution logic testable without standing up `cookies()`.
 */

export const ADMIN_COMPANY_COOKIE = "sonar_admin_company";

export type AdminCompanyResolution = {
  /**
   * The company id to scope queries to. `null` only when ctx is
   * super_admin AND no companies exist — the page should branch on
   * that before calling listX(). For admin/member it's always
   * ctx.companyId.
   */
  companyId: string | null;
  /**
   * The value to feed back into the EmpresaFilter's <select>. Empty
   * string when the filter isn't rendered (non-super_admin) or when
   * there are no companies to pick.
   */
  selectedCompany: string;
};

export async function readAdminCompanyCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(ADMIN_COMPANY_COOKIE)?.value ?? null;
}

/**
 * Resolve the in-view company for an admin page.
 *
 *   - admin / member: cookie is ignored, scope comes from the session.
 *   - super_admin: cookie value validated against `companies`. Invalid
 *     or stale (company deleted, cross-tenant uuid) falls back to the
 *     first company by name — same behaviour the old `?empresa=`
 *     validator had, so the UX doesn't change.
 *
 * Pure function: caller passes the cookie value in. Stays trivially
 * unit-testable without touching `next/headers`.
 */
export function resolveAdminCompany(
  ctx: CompanyContext,
  companies: { id: string; name: string }[],
  cookieValue: string | null,
): AdminCompanyResolution {
  if (ctx.role !== "super_admin") {
    return { companyId: ctx.companyId, selectedCompany: "" };
  }
  if (companies.length === 0) {
    return { companyId: null, selectedCompany: "" };
  }
  const valid =
    cookieValue !== null && companies.some((c) => c.id === cookieValue);
  const resolved = valid ? cookieValue! : companies[0]!.id;
  return { companyId: resolved, selectedCompany: resolved };
}
