"use client";

/**
 * Controlled name/email search input. Filtering is in-memory in the
 * parent List (instant at this volume), so there is no debounce and
 * no URL writing — just value/onChange.
 */
export function SearchBox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="text"
      inputMode="search"
      placeholder="Buscar por nome ou e-mail..."
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full max-w-xs rounded-[var(--radius-md)] border border-border-default bg-surface-card text-text-primary"
      style={{
        fontSize: "var(--text-sm)",
        padding: "var(--input-py) var(--input-px)",
      }}
    />
  );
}
