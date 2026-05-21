"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { SectionOption } from "../queries";

const LIST_PATH = "/admin/questions";

/**
 * Section filter as a dropdown of checkboxes (a flat row of all
 * sections would crowd the header and confuse). URL state ?sections=
 * (comma-separated ids); empty = all. Options are listed in the same
 * order as the Seções screen (display_order — the page provides them
 * already sorted). Closes on outside-click + ESC. Keeps ?empresa=.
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
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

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

  const label =
    selected.length === 0
      ? "Todas as seções"
      : `${selected.length} ${selected.length > 1 ? "seções selecionadas" : "seção selecionada"}`;

  return (
    <div ref={wrapRef} style={{ position: "relative", alignSelf: "flex-start" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="true"
        aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-border-default bg-surface-card px-3 py-2 text-text-secondary transition-colors hover:text-text-primary"
        style={{ fontSize: "var(--text-sm)" }}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="m8 12 3 3 5-5" />
        </svg>
        <span>{label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "transform var(--duration-fast) var(--ease-out-water)" }}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute z-50 mt-1 flex max-h-[320px] w-[260px] flex-col gap-0.5 overflow-y-auto rounded-[var(--radius-md)] border border-border-default bg-surface-card p-2 shadow-[var(--shadow-md)]"
        >
          {sections.map((s) => (
            <label
              key={s.id}
              className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-text-primary transition-colors hover:bg-neutral-100"
              style={{ fontSize: "var(--text-sm)" }}
            >
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={() => toggle(s.id)}
                className="accent-sonar-500"
              />
              <span>
                {s.name}
                {!s.isActive && (
                  <span className="text-text-tertiary"> (desativada)</span>
                )}
              </span>
            </label>
          ))}
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => navigate([])}
              className="mt-1 border-t border-border-subtle px-2 pt-2 text-left text-text-tertiary hover:text-text-primary"
              style={{ fontSize: "var(--text-xs)" }}
            >
              Limpar seleção
            </button>
          )}
        </div>
      )}
    </div>
  );
}
