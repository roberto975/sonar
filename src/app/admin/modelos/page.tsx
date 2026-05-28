import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import {
  listAvailableSections,
  listCompanies,
  listTemplates,
} from "./queries";
import { TemplatesList } from "./components/TemplatesList";

/**
 * Modelos — admin CRUD (Sprint 1, post-M0019). Thin server wrapper.
 * Resolves the in-view company (admin → session; super_admin →
 * sonar_admin_company cookie) and hands off to the client island.
 * Order is fixed at createdAt ASC (oldest first — the natural build
 * order); the client provides the search input and the "Mostrar
 * desativados" filter.
 */
export default async function ModelosPage() {
  const ctx = await getCompanyContext();

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Modelos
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

  const [templatesRows, availableSections] = await Promise.all([
    listTemplates(ctx, companyId),
    listAvailableSections(ctx, companyId),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <TemplatesList
        templates={templatesRows}
        availableSections={availableSections}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
      />
    </div>
  );
}
