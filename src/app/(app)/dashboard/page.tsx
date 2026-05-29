import { auth } from "@/auth";
import { getCompanyContext } from "@/lib/auth/context";
import { firstName } from "@/lib/format/names";

import CompletedEvaluations from "./components/CompletedEvaluations";
import Greeting from "./components/Greeting";
import MyReports from "./components/MyReports";
import PendingEvaluations from "./components/PendingEvaluations";
import StatsOverview from "./components/StatsOverview";
import {
  listCompletedForEvaluator,
  listEvaluateeReports,
  listPendingForEvaluator,
} from "./queries";

/**
 * Sonar — dashboard do colaborador.
 *
 * Entry point pós-login pra members. O proxy promove admins/super_admin
 * pra /admin antes de chegar aqui, então a tela é ergonomicamente
 * desenhada pra evaluator/evaluatee — sem CTAs de gestão.
 *
 * Three sections, derived from three independent queries that are
 * fired in parallel to keep TTFB tight even on cold connections.
 *
 *   - Pendentes: where I'm an evaluator and the cycle window is open.
 *   - Concluídas: where I've already submitted.
 *   - Meus relatórios: where I'm an evaluatee, with the qualitative
 *     report status (collecting → partial → available / unavailable).
 *
 * `getCompanyContext()` is the auth gate. `auth()` is the free
 * per-request cache hit used to pull the display name for the
 * greeting (and the userId for the queries — also available via ctx,
 * but ctx already requires the auth() call upstream, so we pay no
 * extra round-trip).
 */
export default async function DashboardPage() {
  const ctx = await getCompanyContext();
  const session = await auth();
  const userId = ctx.userId;
  const displayName = firstName(session?.user?.name ?? "");

  const [pending, completed, reports] = await Promise.all([
    listPendingForEvaluator(ctx, userId),
    listCompletedForEvaluator(ctx, userId),
    listEvaluateeReports(ctx, userId),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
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
    </div>
  );
}
