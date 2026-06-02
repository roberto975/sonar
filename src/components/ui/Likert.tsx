"use client";

/**
 * Likert 1–5 — the per-question response control (Sprint 3 /avaliar).
 *
 * Mirrors the design system (design-system/showcase.html), with ONE
 * deliberate change: hover OUTLINES the border (+ a soft ring) instead of
 * filling the card background (Roberto, 2026-06-02). The selected state
 * still fills with the weighted red→green color.
 *
 * Styling lives in globals.css (`.likert-cell` + `--likert-*` tokens);
 * this is the controlled React wrapper. Pass `value` (1–5 or null) +
 * `onChange`. Rendered as an ARIA radiogroup.
 */

/** Default 1–5 anchors: the classic balanced agreement scale (2 negative /
 *  neutral / 2 positive). Questions are phrased as statements, so the
 *  respondent rates how much they agree. Overridable per question via the
 *  `labels` prop if a scale ever needs different wording. */
export const LIKERT_LABELS = [
  "Discordo totalmente",
  "Discordo",
  "Neutro",
  "Concordo",
  "Concordo totalmente",
] as const;

export function Likert({
  value,
  onChange,
  labels = LIKERT_LABELS,
  disabled = false,
  ariaLabel,
}: {
  value: number | null;
  onChange: (value: number) => void;
  labels?: readonly string[];
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-5"
    >
      {labels.map((label, index) => {
        const optionValue = index + 1;
        const selected = value === optionValue;
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${optionValue} — ${label}`}
            disabled={disabled}
            data-v={optionValue}
            data-selected={selected || undefined}
            onClick={() => onChange(optionValue)}
            className="likert-cell"
          >
            <span className="likert-num">
              {String(optionValue).padStart(2, "0")}
            </span>
            <span className="likert-lbl">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
