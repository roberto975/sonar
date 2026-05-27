"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { getCompanyContext } from "@/lib/auth/context";
import { ADMIN_COMPANY_COOKIE } from "@/lib/auth/admin-company";

import { listCompanies } from "./colaboradores/queries";

/**
 * Persist the super_admin's company selection in an HttpOnly cookie
 * scoped to /admin. See src/lib/auth/admin-company.ts for the
 * rationale (privacy hygiene + cross-page persistence).
 *
 * Throws on misuse:
 *   - non-super_admin caller: the EmpresaFilter never renders for
 *     them, so reaching here means the form was submitted manually.
 *   - companyId not in `listCompanies(ctx)`: refuses to set garbage.
 *
 * `revalidatePath("/admin", "layout")` rebuilds the layout subtree so
 * every Server Component re-reads the cookie on the next render. The
 * client doesn't need to call router.refresh() after this action —
 * the revalidation handles it.
 */
export async function setAdminCompanyAction(companyId: string): Promise<void> {
  const ctx = await getCompanyContext();
  if (ctx.role !== "super_admin") {
    throw new Error(
      "setAdminCompanyAction: only super_admin can switch in-view company",
    );
  }

  const companies = await listCompanies(ctx);
  if (!companies.some((c) => c.id === companyId)) {
    throw new Error(
      `setAdminCompanyAction: companyId ${companyId} is not in scope`,
    );
  }

  const store = await cookies();
  store.set(ADMIN_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/admin",
    maxAge: 60 * 60 * 24 * 365,
  });

  revalidatePath("/admin", "layout");
}
