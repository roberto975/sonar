"use client";

import { useState, type ReactNode } from "react";

/**
 * Sonar — collapsible building blocks for the dashboards.
 *
 * `ExpandableSection` is a top-level dashboard section (card with a
 * clickable header: title + optional count badge + chevron). `Disclosure`
 * is the lighter nested row used inside a section (a cycle, an evaluatee)
 * — its `summary` is always visible and the body expands on click.
 *
 * Both are client components (local open state). The pointer cursor on
 * the header buttons comes from the global base rule in globals.css.
 */

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-text-tertiary"
      style={{
        transform: open ? "rotate(90deg)" : "rotate(0deg)",
        transition: "transform var(--duration-fast) var(--ease-out-water)",
      }}
    >
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export function ExpandableSection({
  title,
  count,
  defaultOpen = false,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="mt-6 overflow-hidden rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-6 text-left"
      >
        <span className="flex items-center gap-2">
          <span className="text-lg font-semibold text-text-primary">
            {title}
          </span>
          {count !== undefined && (
            <span className="inline-flex min-w-[1.5rem] items-center justify-center rounded-full bg-surface-shallow px-2 py-0.5 text-xs font-medium text-text-secondary">
              {count}
            </span>
          )}
        </span>
        <Chevron open={open} />
      </button>
      {open && <div className="px-6 pb-6">{children}</div>}
    </section>
  );
}

export function Disclosure({
  summary,
  defaultOpen = false,
  children,
}: {
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-3 text-left"
      >
        <span className="min-w-0 flex-1">{summary}</span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="border-t border-border-subtle p-3">{children}</div>
      )}
    </div>
  );
}
