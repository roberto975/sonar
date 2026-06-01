import { auth } from "@/auth";
import CompletedEvaluations from "@/app/(app)/dashboard/components/CompletedEvaluations";
import Greeting from "@/app/(app)/dashboard/components/Greeting";
import MyReports from "@/app/(app)/dashboard/components/MyReports";
import PendingEvaluations from "@/app/(app)/dashboard/components/PendingEvaluations";
import StatsOverview from "@/app/(app)/dashboard/components/StatsOverview";
import {
  listCompletedForEvaluator,
  listEvaluateeReports,
  listPendingForEvaluator,
} from "@/app/(app)/dashboard/queries";
import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";
import { firstName } from "@/lib/format/names";

import { EmpresaFilter } from "./colaboradores/components/EmpresaFilter";
import { listCompanies } from "./colaboradores/queries";
import CyclesOverview from "./components/CyclesOverview";
import { listCompanyCyclesOverview } from "./queries";

/**
 * Sonar — admin home (painel administrativo).
 *
 * Two layers stacked in the same shell:
 *
 *   1. Personal layer — admins are also evaluators/evaluatees in the
 *      cycles they administer. The same three blocks rendered on the
 *      member dashboard (Pendentes / Concluídas / Meus relatórios) are
 *      reused as-is via direct import from src/app/(app)/dashboard/
 *      components. Identity of these blocks is intentional: an admin
 *      who is also an evaluator should not have to switch contexts to
 *      respond, and a deduplicated component avoids drift between the
 *      two views.
 *
 *   2. Global layer — one card per active/closed cycle in the in-view
 *      company, listing each evaluatee's progress. This is what an
 *      operator needs to see at a glance: "is anything stuck?"
 *
 * Super_admin gets an `EmpresaFilter` at the top. The cookie value
 * (sonar_admin_company) resolves the in-view company and feeds the
 * cycles overview. The PERSONAL layer is NOT re-scoped by that cookie
 * — those blocks are tied to the super_admin's own userId and the
 * cookie's only role is to scope cross-tenant lookups.
 *
 * `getCompanyContext()` plus `assertCompanyActive()` already ran in
 * the layout, so by here the session is valid and (for admin) the
 * company is active.
 */
export default async function AdminHomePage() {
  const ctx = await getCompanyContext();
  const session = await auth();
  const displayName = firstName(session?.user?.name ?? session?.user?.email ?? "");

  // Personal blocks are always tied to the caller's own userId, never
  // to the cookie-selected company. RLS handles tenant scoping for
  // admins; for super_admin (companyId on session is null), these
  // queries naturally return empty since super_admin has no
  // assignments.
  const [pending, completed, reports] = await Promise.all([
    listPendingForEvaluator(ctx, ctx.userId),
    listCompletedForEvaluator(ctx, ctx.userId),
    listEvaluateeReports(ctx, ctx.userId),
  ]);

  // Super_admin path: load companies, resolve cookie, render filter.
  // Admin path: companies list is empty; selector is not rendered.
  const companies = await listCompanies(ctx);
  const cookieValue = await readAdminCompanyCookie();
  const { companyId, selectedCompany } = resolveAdminCompany(
    ctx,
    companies,
    cookieValue,
  );

  // Super_admin with zero companies in the system — render an honest
  // empty state and bail before touching cycle-scoped queries.
  if (ctx.role === "super_admin" && companyId === null) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <Greeting firstName={displayName} />
        <p className="mt-6 text-sm text-text-secondary">
          Nenhuma empresa cadastrada ainda.
        </p>
      </div>
    );
  }

  // companyId is guaranteed non-null beyond this point: admins always
  // have one from their session; super_admin's null path was just
  // short-circuited above.
  const cyclesOverview = await listCompanyCyclesOverview(ctx, companyId!);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      {ctx.role === "super_admin" && companies.length > 0 && (
        <div className="mb-6 flex justify-end">
          <EmpresaFilter companies={companies} selected={selectedCompany} />
        </div>
      )}

      <Greeting firstName={displayName} />
      <StatsOverview
        pendingCount={pending.length}
        completedCount={completed.length}
        reportsCount={reports.length}
      />

      <section className="mt-10 rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-6">
        <h2 className="text-lg font-semibold text-text-primary">
          Avaliações pendentes
        </h2>
        <div className="mt-4">
          <PendingEvaluations items={pending} />
        </div>
      </section>

      <section className="mt-10 rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-6">
        <h2 className="text-lg font-semibold text-text-primary">
          Histórico de avaliações
        </h2>
        <div className="mt-4">
          <CompletedEvaluations items={completed} />
        </div>
      </section>

      <section className="mt-10 rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-6">
        <h2 className="text-lg font-semibold text-text-primary">
          Meus relatórios
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          Ciclos em que você está sendo avaliado.
        </p>
        <div className="mt-4">
          <MyReports items={reports} />
        </div>
      </section>

      <section className="mt-10 rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-6">
        <h2 className="text-lg font-semibold text-text-primary">Ciclos</h2>
        <p className="mt-1 text-sm text-text-secondary">
          Progresso de cada avaliado nos ciclos ativos e encerrados.
        </p>
        <div className="mt-4">
          <CyclesOverview cycles={cyclesOverview} />
        </div>
      </section>
    </div>
  );
}
