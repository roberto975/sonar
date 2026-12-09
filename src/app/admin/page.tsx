import { Suspense } from "react";

import CompletedEvaluations from "@/app/(app)/dashboard/components/CompletedEvaluations";
import { DashboardFlash } from "@/app/(app)/dashboard/components/DashboardFlash";
import FeedbackDuties from "@/app/(app)/dashboard/components/FeedbackDuties";
import Greeting from "@/app/(app)/dashboard/components/Greeting";
import MyReports from "@/app/(app)/dashboard/components/MyReports";
import PendingEvaluations from "@/app/(app)/dashboard/components/PendingEvaluations";
import {
  listCompletedForEvaluator,
  listEvaluateeReports,
  listFeedbackDuties,
  listPendingForEvaluator,
} from "@/app/(app)/dashboard/queries";
import { auth } from "@/auth";
import { ExpandableSection } from "@/components/ui/ExpandableSection";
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
 * Two layers, all in collapsible sections with a count in the title:
 *
 *   1. Personal layer — admins are also evaluators/evaluatees. The same
 *      three member-dashboard blocks (Meus relatórios / Avaliações
 *      pendentes / Histórico) are reused as-is, tied to the caller's own
 *      userId, so an admin who is also an evaluator responds without
 *      switching context.
 *   2. Global layer — "Ciclos" (open by default, last): one row per
 *      active/closed cycle in the in-view company; drill down cycle →
 *      avaliado → avaliadores to see progress.
 *
 * Super_admin gets an `EmpresaFilter`; the cookie scopes only the global
 * cycles layer, never the personal blocks (those are the caller's own).
 * `getCompanyContext()` + `assertCompanyActive()` already ran in the
 * layout, so the session is valid and (for admin) the company is active.
 */
export default async function AdminHomePage() {
  const ctx = await getCompanyContext();
  const session = await auth();
  const displayName = firstName(
    session?.user?.name ?? session?.user?.email ?? "",
  );

  // Personal blocks are always tied to the caller's own userId, never to
  // the cookie-selected company. For super_admin (no company on session)
  // these naturally return empty (no assignments).
  const [pending, completed, reports, feedbackDuties] = await Promise.all([
    listPendingForEvaluator(ctx, ctx.userId),
    listCompletedForEvaluator(ctx, ctx.userId),
    listEvaluateeReports(ctx, ctx.userId),
    listFeedbackDuties(ctx, ctx.userId),
  ]);

  const companies = await listCompanies(ctx);
  const cookieValue = await readAdminCompanyCookie();
  const { companyId, selectedCompany } = resolveAdminCompany(
    ctx,
    companies,
    cookieValue,
  );

  // Super_admin with zero companies — honest empty state, bail before
  // touching cycle-scoped queries.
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

  // companyId is non-null beyond here: admins always have one; the
  // super_admin null path was just short-circuited.
  const cyclesOverview = await listCompanyCyclesOverview(ctx, companyId!);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      {ctx.role === "super_admin" && companies.length > 0 && (
        <div className="mb-6 flex justify-end">
          <EmpresaFilter companies={companies} selected={selectedCompany} />
        </div>
      )}

      {/* "Avaliação enviada" / "já enviada": admins answer evaluations too
          (M0030) and the proxy brings them here from /dashboard. */}
      <Suspense fallback={null}>
        <DashboardFlash />
      </Suspense>

      <Greeting firstName={displayName} />

      <ExpandableSection
        title="Meus relatórios"
        count={reports.length}
        defaultOpen
      >
        <MyReports items={reports} />
      </ExpandableSection>

      {/* M0042: the people this admin gives the feedback conversation to. */}
      {feedbackDuties.length > 0 && (
        <ExpandableSection
          title="Devolutivas"
          count={feedbackDuties.length}
          defaultOpen
        >
          <FeedbackDuties items={feedbackDuties} />
        </ExpandableSection>
      )}

      {/* Open whenever there is work waiting (smoke-test finding
          2026-06-12) — admins are evaluators too (M0030), and their
          pending list deserves the same prominence the member dash
          gives it. */}
      <ExpandableSection
        title="Avaliações pendentes"
        count={pending.length}
        defaultOpen={pending.length > 0}
      >
        <PendingEvaluations items={pending} />
      </ExpandableSection>

      <ExpandableSection
        title="Histórico de avaliações"
        count={completed.length}
      >
        <CompletedEvaluations items={completed} />
      </ExpandableSection>

      <ExpandableSection title="Ciclos" count={cyclesOverview.length} defaultOpen>
        <CyclesOverview cycles={cyclesOverview} />
      </ExpandableSection>
    </div>
  );
}
