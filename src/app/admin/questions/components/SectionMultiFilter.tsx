"use client";

import { useRouter } from "next/navigation";

import type { SectionOption } from "../queries";

const LIST_PATH = "/admin/questions";

/**
 * Multi-select section filter as toggle chips, URL state ?sections=
 * (comma-separated ids). Empty = all sections shown. Selecting chips
 * narrows the visible blocks (and the page auto-expands them). Keeps
 * ?empresa= so the super_admin company stays in view.
 */
export function SectionMultiFilter({
  sections,
  selected,
  empresa,
}: {
  sections: SectionOption[];
  selected: string[];
  empresa?: string;
}) {
  const router = useRouter();

  function navigate(nextSelected: string[]) {
    const params = new URLSearchParams();
    if (empresa) params.set("empresa", empresa);
    if (nextSelected.length > 0) params.set("sections", nextSelected.join(","));
    const qs = params.toString();
    router.replace(qs ? `${LIST_PATH}?${qs}` : LIST_PATH, { scroll: false });
  }

  function toggle(id: string) {
    navigate(
      selected.includes(id)
        ? selected.filter((x) => x !== id)
        : [...selected, id],
    );
  }

  if (sections.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-text-tertiary" style={{ fontSize: "var(--text-xs)" }}>
        Filtrar seções:
      </span>
      {sections.map((s) => {
        const active = selected.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => toggle(s.id)}
            aria-pressed={active}
            className="rounded-[var(--radius-full)] border px-3 py-1 transition-colors"
            style={{
              fontSize: "var(--text-xs)",
              color: active ? "var(--sonar-700)" : "var(--text-secondary)",
              background: active
                ? "color-mix(in oklab, var(--sonar-500) 12%, transparent)"
                : "var(--surface-card)",
              borderColor: active
                ? "color-mix(in oklab, var(--sonar-500) 35%, transparent)"
                : "var(--border-default)",
            }}
          >
            {s.name}
            {!s.isActive && " (desativada)"}
          </button>
        );
      })}
      {selected.length > 0 && (
        <button
          type="button"
          onClick={() => navigate([])}
          className="text-text-tertiary underline-offset-2 hover:text-text-primary hover:underline"
          style={{ fontSize: "var(--text-xs)" }}
        >
          Limpar
        </button>
      )}
    </div>
  );
}
