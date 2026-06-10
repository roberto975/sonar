import { type ReportBucketMeta } from "@/lib/anonymity/response-planning";

/**
 * Sonar — presentational report pieces shared by the interactive screen
 * (ReportExplorer) and the print/PDF route. Server-safe: no hooks, no
 * handlers; importing from a client module keeps them client there, and
 * server-rendered on the print page.
 */

/**
 * "Você foi avaliado por": the §3.5 composition persisted at close
 * (cycle_report_meta.buckets, M0031). Counts are respondents pooled per
 * bucket — metadata the grouping rule already deems shareable, never
 * attribution (and never NAMES — decision 2026-06-10, model "a": listing
 * who responded would leak response status and narrow stylometric
 * attribution of comments). Hidden entirely for cycles finalized before
 * M0031 (no stored composition).
 */
export function CompositionBanner({
  buckets,
  hasSelf,
}: {
  buckets: ReportBucketMeta[];
  hasSelf: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-text-secondary">Você foi avaliado por</span>
      {buckets.map((bucket) => (
        <span
          key={bucket.slug}
          className="rounded-full border px-3 py-1 text-xs font-medium text-text-primary"
          style={{
            background: "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
          }}
        >
          {bucket.label} ({bucket.count})
        </span>
      ))}
      {hasSelf && (
        <span
          className="rounded-full border px-3 py-1 text-xs font-medium text-text-secondary"
          style={{
            background: "var(--surface-card)",
            borderColor: "var(--border-default)",
          }}
        >
          Autoavaliação
        </span>
      )}
    </div>
  );
}

/** The ▼/▲ marker legend for the section detail, shown once in the header
 *  (was repeated at the bottom of SectionGauges before 2026-06-10). */
export function MarkerLegend({
  evaluatorsLabel,
  hasSelf,
}: {
  evaluatorsLabel: string;
  hasSelf: boolean;
}) {
  return (
    <span className="flex items-center gap-4 text-xs text-text-secondary">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          style={{
            width: 0,
            height: 0,
            borderLeft: "4px solid transparent",
            borderRight: "4px solid transparent",
            borderTop: "6px solid var(--sonar-500)",
          }}
        />
        {evaluatorsLabel}
      </span>
      {hasSelf && (
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            style={{
              width: 0,
              height: 0,
              borderLeft: "4px solid transparent",
              borderRight: "4px solid transparent",
              borderBottom: "6px solid var(--text-secondary)",
            }}
          />
          Você
        </span>
      )}
    </span>
  );
}
