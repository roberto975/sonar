/**
 * Sonar — dashboard stats overview.
 *
 * Three at-a-glance counters. Counts are derived from the same arrays
 * the three sections render below, so there's a single source of
 * truth — if the lists change, the counters change too without a
 * separate query.
 *
 * Privacy note: "Meus relatórios" counts the number of cycles the user
 * has been included in as evaluatee. It does NOT count respondents or
 * answers — that would risk inferring evaluator activity from the
 * sidebar.
 */
interface StatsOverviewProps {
  pendingCount: number;
  completedCount: number;
  reportsCount: number;
}

interface StatCardProps {
  label: string;
  value: number;
  hint: string;
}

function StatCard({ label, value, hint }: StatCardProps) {
  return (
    <div
      className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-5"
      title={hint}
    >
      <div className="text-3xl font-bold text-text-primary">{value}</div>
      <div className="mt-1 text-sm text-text-secondary">{label}</div>
    </div>
  );
}

export default function StatsOverview({
  pendingCount,
  completedCount,
  reportsCount,
}: StatsOverviewProps) {
  return (
    <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
      <StatCard
        label="Pendentes"
        value={pendingCount}
        hint="Avaliações que você precisa responder."
      />
      <StatCard
        label="Concluídas"
        value={completedCount}
        hint="Avaliações que você já respondeu."
      />
      <StatCard
        label="Meus relatórios"
        value={reportsCount}
        hint="Ciclos em que você está sendo avaliado."
      />
    </div>
  );
}
