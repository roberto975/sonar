import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import {
  getCompanyName,
  listCompanies,
  listMembers,
  MEMBER_SORT_KEYS,
  type MemberSortKey,
  type SortDir,
} from "./queries";
import { List } from "./components/List";

/**
 * Colaboradores — listing (Gate 3A, read-only).
 *
 * Auth/policy is already enforced upstream: the proxy keeps members
 * out of /admin/*, and admin/layout.tsx ran getCompanyContext() +
 * assertCompanyActive(). We re-derive the context here (auth() is
 * cached per request, so this is free) rather than prop-drill from
 * the layout.
 *
 * This Server Component does ONLY the DB-scoped work: fetch every
 * member (active + inactive) of the company in scope. Search and the
 * active/inactive toggle are in-memory in the client List — at
 * 10–100 employees that is instant and avoids a server round-trip
 * per keystroke. Trade-off accepted: q/mostrar_inativos are not
 * bookmarkable.
 *
 * Scoping:
 *   - admin: RLS auto-scopes to their company; companyId from session.
 *   - super_admin: RLS admits all rows, so we pass an explicit
 *     companyId. The in-view company is persisted in the
 *     sonar_admin_company cookie (HttpOnly, /admin scope) — see
 *     src/lib/auth/admin-company.ts for why it isn't in the URL.
 *
 * Mutations (Cadastrar/Editar/…) are Gate 3B — placeholders for now.
 */
export default async function ColaboradoresPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; dir?: string }>;
}) {
  const ctx = await getCompanyContext();
  const sp = await searchParams;

  // Validate sort against the whitelist (never trust ?sort=); default
  // Nome ASC. Server-side ORDER BY, so the order survives refresh and
  // shared links.
  const sort: MemberSortKey = (MEMBER_SORT_KEYS as readonly string[]).includes(
    sp.sort ?? "",
  )
    ? (sp.sort as MemberSortKey)
    : "name";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";

  const companies = await listCompanies(ctx); // [] unless super_admin

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Colaboradores
        </h1>
        <p className="mt-4 text-sm text-text-secondary">
          Nenhuma empresa cadastrada ainda.
        </p>
      </div>
    );
  }

  // super_admin's in-view company comes from the sonar_admin_company
  // cookie (HttpOnly, /admin scope) instead of ?empresa= — keeps the
  // UUID out of the URL and persists naturally across sidebar nav.
  const cookieValue = await readAdminCompanyCookie();
  const { companyId: resolvedId, selectedCompany } = resolveAdminCompany(
    ctx,
    companies,
    cookieValue,
  );
  // companyId can only be null when super_admin + no companies, which
  // we already short-circuited above; from here on it's always set.
  const companyId = resolvedId!;

  const members = await listMembers(ctx, companyId, sort, dir);

  // Company name for the create modal's "Empresa: X" line. super_admin
  // reads it from the already-loaded list; admin fetches its own.
  const companyName =
    ctx.role === "super_admin"
      ? (companies.find((c) => c.id === companyId)?.name ?? null)
      : await getCompanyName(ctx, companyId);

  // Thin wrapper: the title row, "Cadastrar colaborador" button,
  // EmpresaFilter, flash, table and the create/edit Modal all live in
  // <List> now (client) — same structure as the categorias screen, so
  // the create/edit modals can share state with the row actions.
  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <List
        members={members}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
        companyId={companyId}
        companyName={companyName}
        sort={sort}
        dir={dir}
      />
    </div>
  );
}
