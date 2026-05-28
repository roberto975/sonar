"use client";

/**
 * Shared modal dialog. Used by the admin CRUD screens for create/edit
 * forms (categorias now; colaboradores migrates next).
 *
 * Centering is a fixed full-viewport flex container — `inset-0 flex
 * items-center justify-center` — so the panel is ALWAYS centered
 * regardless of scroll position or content height. (The earlier
 * attempt used a native <dialog> that rendered top-left when
 * showModal() didn't engage; this avoids that class of bug entirely.)
 *
 * Styling is Tailwind utilities + var() tokens — the surface-card /
 * border / shadow language of the rest of the app, no new globals.css
 * classes, no dependency. Backdrop dim matches the mobile nav drawer
 * (color-mix over --neutral-1000 + blur).
 *
 * Behavior: closes on backdrop click and Escape; focuses the first
 * focusable control on open; locks body scroll while open. The panel
 * stops click propagation so clicks inside don't close it.
 */

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

function IconClose() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/**
 * Width sizes. Defaults to "lg" (max-w-2xl = 42rem ≈ 672px) — wide
 * enough for two-column form layouts and the SectionPicker without
 * crowding. "md" stays available for simple confirm-style modals;
 * "xl" (max-w-4xl ≈ 896px) for content-heavy pickers if needed.
 */
type ModalSize = "md" | "lg" | "xl";

const SIZE_CLASS: Record<ModalSize, string> = {
  md: "max-w-md",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
};

export function Modal({
  open,
  onClose,
  title,
  children,
  size = "lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: ModalSize;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);

    // Focus the first focusable control in the panel.
    const first = panelRef.current?.querySelector<HTMLElement>(
      'input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])',
    );
    first?.focus();

    // Lock background scroll while the modal is open.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0"
        style={{
          background: "color-mix(in oklab, var(--neutral-1000) 45%, transparent)",
          backdropFilter: "blur(2px)",
        }}
      />
      {/* Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex max-h-[90vh] w-full ${SIZE_CLASS[size]} flex-col overflow-y-auto rounded-[var(--radius-lg)] border border-border-default bg-surface-card p-6 shadow-[var(--shadow-lg)]`}
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-text-primary">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="inline-flex items-center justify-center rounded-[var(--radius-md)] p-1.5 text-text-secondary transition-colors hover:bg-neutral-100 hover:text-text-primary"
          >
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
