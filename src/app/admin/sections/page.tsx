import { getCompanyContext } from "@/lib/auth/context";

import {
  listCompanies,
  listSections,
  SECTION_SORT_KEYS,
  type SectionSortKey,
  type SortDir,
} from "./queries";
import { SectionsList } from "./components/SectionsList";

/**
 * Seções — admin CRUD (Sprint 1 dia 4, Parte B). Thin server wrapper,
 * same shape as the categorias page: validate ?sort/?dir against the
 * whitelist (default display_order ASC), resolve the in-view company
 * (admin → session; super_admin → ?empresa= or first), hand off to the
 * client island. RLS scopes the rows.
 */
export default async function SectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string; sort?: string; dir?: string }>;
}) {
  const ctx = await getCompanyContext();
  const sp = await searchParams;

  const sort: SectionSortKey = (
    SECTION_SORT_KEYS as readonly string[]
  ).includes(sp.sort ?? "")
    ? (sp.sort as SectionSortKey)
    : "displayOrder";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="font-extrabold text-text-primary"
          style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
        >
          Seções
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

  const sections = await listSections(ctx, companyId, sort, dir);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <SectionsList
        sections={sections}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
        sort={sort}
        dir={dir}
        empresa={ctx.role === "super_admin" ? selectedCompany : undefined}
      />
    </div>
  );
}
