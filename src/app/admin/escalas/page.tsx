import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import {
  SCALE_SORT_KEYS,
  listScales,
  listCompanies,
  type ScaleSortKey,
  type SortDir,
} from "./queries";
import { ScalesList } from "./components/ScalesList";

/**
 * Escalas — admin CRUD. Mirrors the categorias page: re-derive ctx
 * (auth() is cached), validate ?sort/?dir against the whitelist, resolve
 * the in-view company (admin → session; super_admin → sonar_admin_company
 * cookie or first company), hand it to the client island. RLS scopes rows.
 *
 * Create/edit happen in the shared <Modal>, so the title row + "Nova
 * Escala" button live inside ScalesList (client).
 */
export default async function EscalasPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; dir?: string }>;
}) {
  const ctx = await getCompanyContext();
  const sp = await searchParams;

  const sort: ScaleSortKey = (SCALE_SORT_KEYS as readonly string[]).includes(
    sp.sort ?? "",
  )
    ? (sp.sort as ScaleSortKey)
    : "name";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Escalas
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

  const scaleRows = await listScales(ctx, companyId, sort, dir);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <ScalesList
        scaleRows={scaleRows}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
        sort={sort}
        dir={dir}
      />
    </div>
  );
}
