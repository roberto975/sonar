/**
 * Sonar — section radar for the 360 report.
 *
 * One axis per section, two overlaid series: the evaluators' mean ("non-self",
 * solid sonar fill) and the self-assessment ("você", dashed) — the self × other
 * contrast that makes a 360 actionable (docs/PRODUCT.md "Meu relatório"; self
 * is NEVER blended into the evaluators' polygon, decision 2026-06-09). Static
 * server-rendered SVG: no chart dependency, theme-reactive via CSS vars, and it
 * echoes the brand's concentric-ring (sonar pulse) motif.
 *
 * Needs ≥3 axes to form a polygon — the caller renders it only then; with 1-2
 * sections the per-section summary alone is shown.
 */

const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 112;
const MAX_SCORE = 5;

export interface RadarSeriesAxis {
  name: string;
  /** Evaluators' mean (non-self). */
  overall: number | null;
  /** Self-assessment mean. */
  self: number | null;
}

function pointAt(value: number, index: number, axisCount: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / axisCount;
  const r = (value / MAX_SCORE) * RADIUS;
  return [CENTER + r * Math.cos(angle), CENTER + r * Math.sin(angle)];
}

function polygonPoints(values: number[], axisCount: number): string {
  return values
    .map((v, i) => pointAt(v, i, axisCount).join(","))
    .join(" ");
}

export function Radar({ axes }: { axes: RadarSeriesAxis[] }) {
  const n = axes.length;
  const hasOverall = axes.every((a) => a.overall !== null);
  const hasSelf = axes.every((a) => a.self !== null);

  return (
    <figure className="flex flex-col items-center gap-3">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="h-auto w-full max-w-sm"
        role="img"
        aria-label="Gráfico radar das médias por seção: avaliadores e autoavaliação."
      >
        {/* Concentric ring polygons (1..5) — the sonar pulse motif. */}
        {Array.from({ length: MAX_SCORE }, (_, k) => k + 1).map((level) => (
          <polygon
            key={level}
            points={polygonPoints(axes.map(() => level), n)}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth={1}
          />
        ))}

        {/* Axis spokes + section labels. */}
        {axes.map((axis, i) => {
          const [ex, ey] = pointAt(MAX_SCORE, i, n);
          const [lx, ly] = pointAt(MAX_SCORE * 1.16, i, n);
          const cos = Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n);
          const anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
          return (
            <g key={axis.name}>
              <line
                x1={CENTER}
                y1={CENTER}
                x2={ex}
                y2={ey}
                stroke="var(--border-subtle)"
                strokeWidth={1}
              />
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                dominantBaseline="middle"
                fill="var(--text-secondary)"
                style={{ fontSize: "10px" }}
              >
                {axis.name}
              </text>
            </g>
          );
        })}

        {/* Evaluators (non-self) — solid sonar fill. */}
        {hasOverall && (
          <polygon
            points={polygonPoints(
              axes.map((a) => a.overall as number),
              n,
            )}
            fill="var(--sonar-500)"
            fillOpacity={0.16}
            stroke="var(--sonar-500)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}

        {/* Self — dashed overlay, no fill. */}
        {hasSelf && (
          <polygon
            points={polygonPoints(
              axes.map((a) => a.self as number),
              n,
            )}
            fill="none"
            stroke="var(--text-secondary)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
            strokeLinejoin="round"
          />
        )}
      </svg>

      <figcaption className="flex items-center gap-5 text-xs text-text-secondary">
        <span className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ background: "var(--sonar-500)" }}
          />
          Avaliadores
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
