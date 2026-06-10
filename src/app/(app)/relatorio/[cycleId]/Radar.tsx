"use client";

/**
 * Sonar — section radar for the 360 report.
 *
 * One axis per section, two overlaid series: the evaluators' mean ("non-self",
 * solid sonar fill) and the self-assessment ("você", dashed) — the self × other
 * contrast that makes a 360 actionable (docs/PRODUCT.md "Meu relatório"; self
 * is NEVER blended into the evaluators' polygon, decision 2026-06-09). Hand-
 * rolled SVG: no chart dependency, theme-reactive via CSS vars, and it echoes
 * the brand's concentric-ring (sonar pulse) motif. Client component only for
 * the hover/focus tooltip (per-axis: section, evaluators' mean, self mean) —
 * the data it receives is already aggregated and anonymity-safe.
 *
 * Needs ≥3 axes to form a polygon — the caller renders it only then; with 1-2
 * sections the per-section summary alone is shown, and past ~8 sections the
 * caller switches to SectionBars (a radar that dense is unreadable).
 */

import { useState } from "react";

import { type RadarAxis } from "@/lib/reports/aggregate";

// Wider than tall: section labels extend horizontally, so the margin that
// matters is the horizontal one. 320×320 with a 112 radius left ~30px for
// text and clipped anything past "Compet…" (bug found in the 2026-06-10
// smoke test) — labels now get ~100px a side plus word-wrapping below.
const WIDTH = 480;
const HEIGHT = 360;
const CENTER_X = WIDTH / 2;
const CENTER_Y = HEIGHT / 2;
const RADIUS = 120;
const MAX_SCORE = 5;
const LABEL_LINE_HEIGHT = 12;
const LABEL_MAX_CHARS = 16;

function pointAt(value: number, index: number, axisCount: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / axisCount;
  const r = (value / MAX_SCORE) * RADIUS;
  return [CENTER_X + r * Math.cos(angle), CENTER_Y + r * Math.sin(angle)];
}

/** Angle of axis `index` (radians, 12 o'clock first, clockwise). */
function angleAt(index: number, axisCount: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / axisCount;
}

/** Invisible pie-slice hit area for one axis: center → arc spanning half the
 *  angular gap to each neighbor, slightly past the label radius. */
function wedgePath(index: number, axisCount: number): string {
  const outer = RADIUS * 1.3;
  const start = angleAt(index, axisCount) - Math.PI / axisCount;
  const end = angleAt(index, axisCount) + Math.PI / axisCount;
  const sx = CENTER_X + outer * Math.cos(start);
  const sy = CENTER_Y + outer * Math.sin(start);
  const ex = CENTER_X + outer * Math.cos(end);
  const ey = CENTER_Y + outer * Math.sin(end);
  return `M ${CENTER_X} ${CENTER_Y} L ${sx} ${sy} A ${outer} ${outer} 0 0 1 ${ex} ${ey} Z`;
}

/** Section mean, one decimal, pt-BR comma (1–5 scale). */
function formatMean(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

/** Greedy word-wrap so long section names ("Competências Comportamentais")
 *  stack into short lines instead of running off the viewBox. */
function wrapLabel(name: string, maxChars = LABEL_MAX_CHARS): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of name.split(" ")) {
    if (current && current.length + 1 + word.length > maxChars) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function polygonPoints(values: number[], axisCount: number): string {
  return values
    .map((v, i) => pointAt(v, i, axisCount).join(","))
    .join(" ");
}

export function Radar({
  axes,
  evaluatorsLabel = "Avaliadores",
}: {
  axes: RadarAxis[];
  /** What the non-self series is called — "Avaliadores", or the selected
   *  bucket's label when the report is filtered (decision 2026-06-10). */
  evaluatorsLabel?: string;
}) {
  const n = axes.length;
  const hasOverall = axes.every((a) => a.overall !== null);
  const hasSelf = axes.every((a) => a.self !== null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const hoveredAxis = hoveredIndex === null ? null : axes[hoveredIndex];

  return (
    <figure className="flex flex-col items-center gap-3">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full max-w-lg"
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

        {/* Axis spokes + word-wrapped section labels. */}
        {axes.map((axis, i) => {
          const [ex, ey] = pointAt(MAX_SCORE, i, n);
          const [lx, ly] = pointAt(MAX_SCORE * 1.14, i, n);
          const cos = Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n);
          const anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
          const lines = wrapLabel(axis.name);
          // Center the wrapped block vertically on the axis endpoint.
          const firstLineY = ly - ((lines.length - 1) * LABEL_LINE_HEIGHT) / 2;
          return (
            <g key={axis.name}>
              <line
                x1={CENTER_X}
                y1={CENTER_Y}
                x2={ex}
                y2={ey}
                stroke="var(--border-subtle)"
                strokeWidth={1}
              />
              <text
                textAnchor={anchor}
                dominantBaseline="middle"
                fill="var(--text-secondary)"
                style={{ fontSize: "11px" }}
              >
                {lines.map((line, lineIndex) => (
                  <tspan
                    key={lineIndex}
                    x={lx}
                    y={firstLineY + lineIndex * LABEL_LINE_HEIGHT}
                  >
                    {line}
                  </tspan>
                ))}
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

        {/* Hovered-axis vertex markers, under the tooltip. */}
        {hoveredAxis && hoveredAxis.overall !== null && (
          <circle
            cx={pointAt(hoveredAxis.overall, hoveredIndex!, n)[0]}
            cy={pointAt(hoveredAxis.overall, hoveredIndex!, n)[1]}
            r={4}
            fill="var(--sonar-500)"
          />
        )}
        {hoveredAxis && hoveredAxis.self !== null && (
          <circle
            cx={pointAt(hoveredAxis.self, hoveredIndex!, n)[0]}
            cy={pointAt(hoveredAxis.self, hoveredIndex!, n)[1]}
            r={3.5}
            fill="none"
            stroke="var(--text-secondary)"
            strokeWidth={1.5}
          />
        )}

        {/* Invisible per-axis hit wedges — painted last so they sit on top of
            every visual layer for hit-testing. Focusable for keyboard users;
            the visible tooltip mirrors the aria-label. */}
        {axes.map((axis, i) => (
          <path
            key={axis.sectionId}
            d={wedgePath(i, n)}
            fill="transparent"
            tabIndex={0}
            aria-label={`${axis.name}: ${evaluatorsLabel} ${
              axis.overall === null ? "sem dados" : formatMean(axis.overall)
            }${axis.self === null ? "" : `, você ${formatMean(axis.self)}`}`}
            onMouseEnter={() => setHoveredIndex(i)}
            onMouseLeave={() => setHoveredIndex(null)}
            onFocus={() => setHoveredIndex(i)}
            onBlur={() => setHoveredIndex(null)}
            style={{ outline: "none", cursor: "default" }}
          />
        ))}

        {hoveredAxis && (
          <AxisTooltip
            axis={hoveredAxis}
            index={hoveredIndex!}
            axisCount={n}
            evaluatorsLabel={evaluatorsLabel}
          />
        )}
      </svg>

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

/**
 * Hover/focus tooltip, drawn in SVG coordinates so it scales with the chart
 * (no DOM-position math). Anchored to the axis' evaluators vertex (self as
 * fallback), flipped/clamped to stay inside the viewBox. pointer-events: none
 * so it never steals the hover from the wedge underneath.
 */
function AxisTooltip({
  axis,
  index,
  axisCount,
  evaluatorsLabel,
}: {
  axis: RadarAxis;
  index: number;
  axisCount: number;
  evaluatorsLabel: string;
}) {
  const lines: string[] = [];
  if (axis.overall !== null)
    lines.push(`${evaluatorsLabel}: ${formatMean(axis.overall)}`);
  if (axis.self !== null) lines.push(`Você: ${formatMean(axis.self)}`);
  if (lines.length === 0) lines.push("Sem dados");

  const anchorValue = axis.overall ?? axis.self ?? MAX_SCORE;
  const [vx, vy] = pointAt(anchorValue, index, axisCount);

  const longest = Math.max(axis.name.length, ...lines.map((l) => l.length));
  const boxWidth = longest * 6.4 + 20;
  const boxHeight = 18 + lines.length * 14 + 8;
  const x = Math.min(Math.max(vx - boxWidth / 2, 4), WIDTH - boxWidth - 4);
  const yAbove = vy - boxHeight - 10;
  const y = yAbove < 4 ? vy + 10 : yAbove;

  return (
    <g pointerEvents="none">
      <rect
        x={x}
        y={y}
        width={boxWidth}
        height={boxHeight}
        rx={6}
        fill="var(--surface-card)"
        stroke="var(--border-default)"
        strokeWidth={1}
      />
      <text
        x={x + 10}
        y={y + 16}
        fill="var(--text-primary)"
        style={{ fontSize: "11px", fontWeight: 600 }}
      >
        {axis.name}
      </text>
      {lines.map((line, lineIndex) => (
        <text
          key={line}
          x={x + 10}
          y={y + 30 + lineIndex * 14}
          fill="var(--text-secondary)"
          style={{ fontSize: "11px" }}
        >
          {line}
        </text>
      ))}
    </g>
  );
}
