import { Suspense } from "react";

import { auth } from "@/auth";
import { ExpandableSection } from "@/components/ui/ExpandableSection";
import { getCompanyContext } from "@/lib/auth/context";
import { firstName } from "@/lib/format/names";

import CompletedEvaluations from "./components/CompletedEvaluations";
import { DashboardFlash } from "./components/DashboardFlash";
import Greeting from "./components/Greeting";
import FeedbackDuties from "./components/FeedbackDuties";
import MyReports from "./components/MyReports";
import PendingEvaluations from "./components/PendingEvaluations";
import {
  listCompletedForEvaluator,
  listEvaluateeReports,
  listFeedbackDuties,
  listPendingForEvaluator,
} from "./queries";

/**
 * Sonar — dashboard do colaborador.
 *
 * Entry point pós-login pra members (o proxy promove admins/super_admin
 * pra /admin antes daqui). Três seções colapsáveis, cada uma com um
 * contador no título — pra não virar um paredão de linhas numa empresa
 * de 40 pessoas, onde um avaliador pode ter 15+ pendências:
 *
 *   - Meus relatórios (aberta por padrão): ciclos em que sou avaliado;
 *     mostra o primeiro + "Mostrar mais".
 *   - Avaliações pendentes: o que preciso responder (janela aberta).
 *   - Histórico de avaliações: o que já respondi, agrupado por ciclo.
 *
 * `getCompanyContext()` é o gate de auth; `auth()` é o hit de cache do
 * request, usado pro nome na saudação + o userId das queries.
 */
export default async function DashboardPage() {
  const ctx = await getCompanyContext();
  const session = await auth();
  const userId = ctx.userId;
  const displayName = firstName(session?.user?.name ?? "");

  const [pending, completed, reports, feedbackDuties] = await Promise.all([
    listPendingForEvaluator(ctx, userId),
    listCompletedForEvaluator(ctx, userId),
    listEvaluateeReports(ctx, userId),
    listFeedbackDuties(ctx, userId),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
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

      {/* Open whenever there is work waiting (smoke-test finding
          2026-06-12) — pending evaluations are the member's main call to
          action; making them one click away buried it. */}
      <ExpandableSection
        title="Avaliações pendentes"
        count={pending.length}
        defaultOpen={pending.length > 0}
      >
        <PendingEvaluations items={pending} />
      </ExpandableSection>

      {/* M0042: only for people who give someone's feedback conversation. */}
      {feedbackDuties.length > 0 && (
        <ExpandableSection
          title="Devolutivas"
          count={feedbackDuties.length}
          defaultOpen
        >
          <FeedbackDuties items={feedbackDuties} />
        </ExpandableSection>
      )}

      <ExpandableSection
        title="Histórico de avaliações"
        count={completed.length}
      >
        <CompletedEvaluations items={completed} />
      </ExpandableSection>
    </div>
  );
}
