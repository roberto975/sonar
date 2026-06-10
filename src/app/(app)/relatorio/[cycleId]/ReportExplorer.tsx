"use client";

/**
 * Sonar — interactive body of the 360 report. PRIVACY-RELEVANT
 * (docs/ANONYMITY.md §3.5; decisions 2026-06-10).
 *
 * Owns three things the smoke test asked for:
 *   1. The composition banner — "Você foi avaliado por: Pares + Líderes +
 *      Gestores (5)". Even when every category pooled into one bucket, the
 *      evaluatee learns WHO fed the numbers (composition metadata, §3.5).
 *   2. The bucket filter — client-side only. Safe by construction: the data
 *      this component receives is ALREADY post-grouping (every bucket ≥3, or
 *      Geral ≥2); filtering re-slices what the server deemed releasable, it
 *      never fetches finer-grained data. The final score and the
 *      self-assessment are deliberately NOT affected (they sit above, in the
 *      server-rendered headline).
 *   3. The series legend, shown once next to "Detalhamento por seção" —
 *      naming the ▼ (evaluators / selected bucket) and ▲ (self) markers.
 *
 * When a bucket is selected, every chart swaps its evaluators series for that
 * bucket's means and its legend for the bucket's label. "Todos os avaliadores"
 * restores the overall view.
 */

import { useMemo, useState } from "react";

import { type ReportBucketMeta } from "@/lib/anonymity/response-planning";
import {
  type QuestionReport,
  type RadarAxis,
  type ReportData,
  type SectionReport,
} from "@/lib/reports/aggregate";

import { Radar } from "./Radar";
import { SectionBars } from "./SectionBars";
import { SectionGauges } from "./SectionGauges";

const ALL_EVALUATORS_LABEL = "Avaliadores";

interface DerivedView {
  radar: RadarAxis[];
  sections: SectionReport[];
  questions: QuestionReport[];
  /** What the charts call the non-self series ("Avaliadores" or the bucket). */
  evaluatorsLabel: string;
}

/** Re-slice the aggregated report to one bucket's series (or pass through on
 *  null). Self is never touched — it is its own series everywhere. */
function deriveView(data: ReportData, selected: string | null): DerivedView {
  if (selected === null) {
    return {
      radar: data.radar,
      sections: data.sections,
      questions: data.questions,
      evaluatorsLabel: ALL_EVALUATORS_LABEL,
    };
  }

  let label = selected;
  const sections: SectionReport[] = data.sections.map((section) => {
    const bucket = section.buckets.find((b) => b.slug === selected) ?? null;
    if (bucket) label = bucket.label;
    return {
      ...section,
      overall: bucket ? { mean: bucket.mean, count: bucket.count } : null,
    };
  });

  const questions: QuestionReport[] = data.questions.map((question) => {
    const bucket = question.buckets.find((b) => b.slug === selected) ?? null;
    if (bucket) label = bucket.label;
    return {
      ...question,
      overall: bucket ? { mean: bucket.mean, count: bucket.count } : null,
      comments: question.comments.filter((c) => c.bucketSlug === selected),
    };
  });

  const radar: RadarAxis[] = sections.map((s) => ({
    sectionId: s.sectionId,
    name: s.name,
    overall: s.overall?.mean ?? null,
    self: s.self,
  }));

  return { radar, sections, questions, evaluatorsLabel: label };
}

export function ReportExplorer({
  data,
  buckets,
}: {
  data: ReportData;
  buckets: ReportBucketMeta[];
}) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const view = useMemo(() => deriveView(data, selectedSlug), [data, selectedSlug]);

  const hasSelf = data.sections.some((s) => s.self !== null);
  // Radar needs ≥3 axes for a polygon; ≥9 axes is unreadable → bars.
  const sectionCount = view.radar.length;
  const useBars = sectionCount >= 9;

  return (
    <div className="flex flex-col gap-6">
      {buckets.length > 0 && (
        <CompositionBanner buckets={buckets} hasSelf={hasSelf} />
      )}

      {buckets.length >= 2 && (
        <BucketFilter
          buckets={buckets}
          selectedSlug={selectedSlug}
          onSelect={setSelectedSlug}
        />
      )}

      {sectionCount >= 3 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-text-primary">
            Médias por seção
          </h2>
          {useBars ? (
            <SectionBars axes={view.radar} evaluatorsLabel={view.evaluatorsLabel} />
          ) : (
            <Radar axes={view.radar} evaluatorsLabel={view.evaluatorsLabel} />
          )}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
          <h2 className="text-sm font-semibold text-text-primary">
            Detalhamento por seção
          </h2>
          <MarkerLegend evaluatorsLabel={view.evaluatorsLabel} hasSelf={hasSelf} />
        </div>
        <SectionGauges
          sections={view.sections}
          questions={view.questions}
          evaluatorsLabel={view.evaluatorsLabel}
        />
      </section>
    </div>
  );
}

/**
 * "Você foi avaliado por": the §3.5 composition persisted at close. Counts are
 * respondents pooled per bucket — metadata the grouping rule already deems
 * shareable, never attribution. Hidden entirely for cycles finalized before
 * M0031 (no stored composition).
 */
function CompositionBanner({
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

/** Bucket selector. Never filters the headline (final score / self) — only
 *  the charts below. Rendered only when there are ≥2 buckets to choose from. */
function BucketFilter({
  buckets,
  selectedSlug,
  onSelect,
}: {
  buckets: ReportBucketMeta[];
  selectedSlug: string | null;
  onSelect: (slug: string | null) => void;
}) {
  const options: { slug: string | null; label: string }[] = [
    { slug: null, label: "Todos os avaliadores" },
    ...buckets.map((b) => ({ slug: b.slug, label: `${b.label} (${b.count})` })),
  ];

  return (
    <div
      role="group"
      aria-label="Filtrar gráficos por grupo de avaliadores"
      className="flex flex-wrap items-center gap-2"
    >
      {options.map((option) => {
        const active = option.slug === selectedSlug;
        return (
          <button
            key={option.slug ?? "all"}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(option.slug)}
            className="rounded-full border px-3 py-1 text-xs font-medium transition-colors"
            style={
              active
                ? {
                    background: "var(--sonar-500)",
                    borderColor: "var(--sonar-500)",
                    color: "var(--neutral-0)",
                  }
                : {
                    background: "var(--surface-card)",
                    borderColor: "var(--border-default)",
                    color: "var(--text-secondary)",
                  }
            }
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** The ▼/▲ marker legend for the section detail, shown once in the header
 *  (was repeated at the bottom of SectionGauges before 2026-06-10). */
function MarkerLegend({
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
