"use client";

/**
 * Controlled "Mostrar inativos" checkbox. Filtering is in-memory in
 * the parent List, so this just reflects/sets a boolean — no URL
 * writing. The whole label is the hit target (checkbox + text both
 * toggle) via label-wrapping; no htmlFor needed.
 */
export function ToggleInativos({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className="flex cursor-pointer items-center gap-2 text-text-secondary"
      style={{ fontSize: "var(--text-sm)" }}
    >
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-sonar-500"
      />
      <span>Mostrar inativos</span>
    </label>
  );
}
