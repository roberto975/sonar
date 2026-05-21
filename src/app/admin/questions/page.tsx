import { getCompanyContext } from "@/lib/auth/context";

import {
  listCompanies,
  listQuestionsGroupedBySection,
  listSectionOptions,
} from "./queries";
import { QuestionsList } from "./components/QuestionsList";

/**
 * Perguntas — admin CRUD (Sprint 1 dia 4, Parte C). Thin server
 * wrapper. Resolves the in-view company (admin → session; super_admin →
 * ?empresa= or first), validates the ?sections= filter against the
 * company's real sections (dropping stale/cross-company ids — so
 * switching company via the EmpresaFilter clears the filter cleanly),
 * and hands the grouped data to the client island.
 *
 * questions has no company_id; RLS scopes via section → company.
 */
export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string; sections?: string }>;
}) {
  const ctx = await getCompanyContext();
  const sp = await searchParams;

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="font-extrabold text-text-primary"
          style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
        >
          Perguntas
        </h1>
        <p
          className="mt-4 text-text-secondary"
          style={{ fontSize: "var(--text-sm)" }}
        >
          Nenhuma empresa cadastrada ainda.
        </p>
      </div>
    );
  }

  let companyId: string;
  let selectedCompany = "";
  if (ctx.role === "super_admin") {
    const fallback = companies[0]!.id;
    const valid = sp.empresa
      ? companies.some((c) => c.id === sp.empresa)
      : false;
    selectedCompany = valid ? sp.empresa! : fallback;
    companyId = selectedCompany;
  } else {
    companyId = ctx.companyId;
  }

  const allSections = await listSectionOptions(ctx, companyId);

  // Validate the ?sections= filter against the company's real sections.
  // Stale/cross-company ids are dropped — if none survive, the filter
  // is effectively empty (all sections shown), which is exactly the
  // desired behavior after switching company.
  const allowedIds = new Set(allSections.map((s) => s.id));
  const sectionFilterIds = (sp.sections ?? "")
    .split(",")
    .filter((id) => id.length > 0 && allowedIds.has(id));

  const groups = await listQuestionsGroupedBySection(
    ctx,
    companyId,
    sectionFilterIds,
  );

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <QuestionsList
        groups={groups}
        allSections={allSections}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
        selected={sectionFilterIds}
        empresa={ctx.role === "super_admin" ? selectedCompany : undefined}
      />
    </div>
  );
}
