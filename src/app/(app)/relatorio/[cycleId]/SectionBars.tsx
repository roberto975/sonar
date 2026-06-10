/**
 * Sonar — section bars for the 360 report: the ≥9-section fallback for the
 * radar (which gets unreadable past ~8 axes — cramped labels, tiny polygon).
 * Same two-series semantics as the radar: the evaluators' mean as a solid
 * sonar bar on a 1–5 track, the self-assessment as a dashed marker — self is
 * NEVER blended into the evaluators' value (decision 2026-06-09). Static
 * server-rendered, theme-reactive via CSS vars, no chart dependency. Carries
 * the section names + numbers itself, so it replaces the per-section list.
 */

import { type RadarAxis } from "@/lib/reports/aggregate";

const MAX_SCORE = 5;

function toPercent(value: number): number {
  return (value / MAX_SCORE) * 100;
}

function formatScore(value: number | null): string {
  if (value === null) return "—";
  return value.toFixed(1).replace(".", ",");
}

export function SectionBars({
  axes,
  evaluatorsLabel = "Avaliadores",
}: {
  axes: RadarAxis[];
  /** What the non-self series is called — "Avaliadores", or the selected
   *  bucket's label when the report is filtered (decision 2026-06-10). */
  evaluatorsLabel?: string;
}) {
  const hasSelf = axes.some((a) => a.self !== null);
  return (
    <figure className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {axes.map((axis) => (
          <li key={axis.sectionId} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-text-primary">{axis.name}</span>
              <span className="text-xs text-text-secondary">
                {evaluatorsLabel}{" "}
                <strong className="text-text-primary">
                  {formatScore(axis.overall)}
                </strong>
                {axis.self !== null && (
                  <>
                    {" · Você "}
                    <strong className="text-text-primary">
                      {formatScore(axis.self)}
                    </strong>
                  </>
                )}
              </span>
            </div>
            <div className="relative h-3 w-full overflow-hidden rounded-full bg-surface-shallow">
              {axis.overall !== null && (
                <div
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{
                    width: `${toPercent(axis.overall)}%`,
                    background: "var(--sonar-500)",
                  }}
                />
              )}
              {axis.self !== null && (
                <div
                  className="absolute inset-y-0"
                  style={{
                    left: `calc(${toPercent(axis.self)}% - 1px)`,
                    borderLeft: "2px dashed var(--text-secondary)",
                  }}
                  aria-hidden
                />
              )}
            </div>
          </li>
        ))}
      </ul>

      <figcaption className="flex items-center gap-5 text-xs text-text-secondary">
        <span className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ background: "var(--sonar-500)" }}
          />
          {evaluatorsLabel}
        </span>
        {hasSelf && (
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-0 w-4 border-t-2 border-dashed"
              style={{ borderColor: "var(--text-secondary)" }}
            />
            Você
          </span>
        )}
      </figcaption>
    </figure>
  );
}
