import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import { listCompanies, listSections } from "./queries";
import { SectionsList } from "./components/SectionsList";

/**
 * Seções — admin CRUD (Sprint 1 dia 4, Parte B). Thin server wrapper.
 * Resolves the in-view company (admin → session; super_admin →
 * sonar_admin_company cookie or first) and hands off to the client
 * island. Order is fixed at display_order ASC because the UI is
 * collapsible cards with ↑/↓ reorder buttons — sortable headers don't
 * apply here. RLS scopes the rows.
 */
export default async function SectionsPage() {
  const ctx = await getCompanyContext();

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Seções
        </h1>
        <p className="mt-4 text-sm text-text-secondary">
          Nenhuma empresa cadastrada ainda.
        </p>
      </div>
    );
  }

  const cookieValue = await readAdminCompanyCookie();
  const { companyId: resolvedId, selectedCompany } = resolveAdminCompany(
    ctx,
    companies,
    cookieValue,
  );
  const companyId = resolvedId!;

  const sections = await listSections(ctx, companyId, "displayOrder", "asc");

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <SectionsList
        sections={sections}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
      />
    </div>
  );
}
