import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import {
  listCompanies,
  listQuestionsGroupedBySection,
  listSectionOptions,
} from "./queries";
import { QuestionsList } from "./components/QuestionsList";

/**
 * Perguntas — admin CRUD (Sprint 1 dia 4, Parte C). Thin server
 * wrapper. Resolves the in-view company (admin → session; super_admin
 * → sonar_admin_company cookie or first) and hands the grouped data
 * to the client island. The section filter is pure client state in
 * QuestionsList (mirrors how Colaboradores handles search /
 * mostrar_inativos): no querystring, no server round-trip per toggle,
 * non-bookmarkable on purpose.
 *
 * questions has no company_id; RLS scopes via section → company.
 */
export default async function QuestionsPage() {
  const ctx = await getCompanyContext();

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Perguntas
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

  const allSections = await listSectionOptions(ctx, companyId);
  const groups = await listQuestionsGroupedBySection(ctx, companyId);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <QuestionsList
        groups={groups}
        allSections={allSections}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
      />
    </div>
  );
}
