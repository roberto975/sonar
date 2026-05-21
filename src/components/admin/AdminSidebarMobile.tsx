"use client";

/**
 * Mobile admin navigation: a hamburger button that opens the sidebar
 * as a left drawer (slide-in + dimmed backdrop). Visible only below
 * `md` (the desktop aside takes over at md+). The showcase has no
 * sidebar drawer (its mobile nav is a topnav <select>), so this is a
 * pragmatic, dependency-free adoption — confirmed with Roberto.
 *
 * Lives in the admin content area (not the global Topbar) so the
 * shared member chrome is untouched. Closes on ESC, backdrop click,
 * and on navigation (AdminNav's onNavigate). Inline SVG icons, per
 * the codebase convention.
 */

import { useEffect, useState } from "react";

import { AdminNav } from "./AdminNav";

function IconMenu() {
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
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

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

export function AdminSidebarMobile({ homeHref }: { homeHref: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir navegação"
        aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-border-default bg-surface-card px-3 py-2 text-text-secondary transition-colors hover:text-text-primary"
        style={{ fontSize: "var(--text-sm)" }}
      >
        <IconMenu />
        Menu
      </button>

      {open ? (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Fechar navegação"
            onClick={() => setOpen(false)}
            className="absolute inset-0"
            style={{
              background:
                "color-mix(in oklab, var(--neutral-1000) 45%, transparent)",
              backdropFilter: "blur(2px)",
            }}
          />
          <div className="absolute inset-y-0 left-0 flex w-[260px] max-w-[80vw] flex-col gap-3 bg-surface-deep p-3">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar navegação"
                className="inline-flex items-center justify-center rounded-[var(--radius-md)] p-2 text-text-secondary transition-colors hover:bg-neutral-100 hover:text-text-primary"
              >
                <IconClose />
              </button>
            </div>
            <AdminNav homeHref={homeHref} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      ) : null}
    </>
  );
}
