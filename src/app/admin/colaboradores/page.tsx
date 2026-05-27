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
 * per keystroke. Only `?empresa=` stays server-side: changing the
 * company (super_admin) changes the DB scope, so it must re-fetch.
 * Trade-off accepted: q/mostrar_inativos are no longer bookmarkable.
 *
 * Scoping:
 *   - admin: RLS auto-scopes to their company; companyId from session.
 *   - super_admin: RLS admits all rows, so we pass an explicit
 *     companyId. The empresa filter is rendered; the selected
 *     company is validated against the real list (a querystring UUID
 *     is untrusted). Default = first company by name (TODO in
 *     EmpresaFilter: persist per user).
 *
 * Mutations (Cadastrar/Editar/…) are Gate 3B — placeholders for now.
 */
export default async function ColaboradoresPage({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string; sort?: string; dir?: string }>;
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
          className="font-extrabold text-text-primary"
          style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
        >
          Colaboradores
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
    // companies is non-empty here (the empty case returned above).
    const fallback = companies[0]!.id;
    const valid = sp.empresa
      ? companies.some((c) => c.id === sp.empresa)
      : false;
    selectedCompany = valid ? sp.empresa! : fallback;
    companyId = selectedCompany;
  } else {
    companyId = ctx.companyId;
  }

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
        empresa={ctx.role === "super_admin" ? selectedCompany : undefined}
      />
    </div>
  );
}
