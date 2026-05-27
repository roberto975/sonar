import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import {
  CATEGORY_SORT_KEYS,
  listCategories,
  listCompanies,
  type CategorySortKey,
  type SortDir,
} from "./queries";
import { CategoriesList } from "./components/CategoriesList";

/**
 * Categorias de Avaliadores — admin CRUD (Sprint 1 dia 4, COMMIT 3).
 * Mirrors the colaboradores page: re-derive ctx (auth() is cached, so
 * it's free), validate ?sort/?dir against the whitelist, resolve the
 * in-view company (admin → session; super_admin → sonar_admin_company
 * cookie or the first company), and hand everything to the client
 * island. RLS does the row scoping.
 *
 * Unlike colaboradores (separate /novo + /[id] routes), create/edit
 * happen in the shared <Modal>, so the title row + "Nova Categoria"
 * button live inside CategoriesList (client) — the only structural
 * difference from the colaboradores layout.
 */
export default async function EvaluatorRoleCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; dir?: string }>;
}) {
  const ctx = await getCompanyContext();
  const sp = await searchParams;

  const sort: CategorySortKey = (
    CATEGORY_SORT_KEYS as readonly string[]
  ).includes(sp.sort ?? "")
    ? (sp.sort as CategorySortKey)
    : "hierarchyLevel";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Categorias de Avaliadores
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

  const categories = await listCategories(ctx, companyId, sort, dir);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <CategoriesList
        categories={categories}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
        sort={sort}
        dir={dir}
      />
    </div>
  );
}
