"use client";

import { useEffect } from "react";
import Link from "next/link";

/**
 * Screen-only chrome for the print route. Two jobs:
 *
 * 1. FORCE LIGHT THEME while mounted: the PDF is paper — white background by
 *    decision (2026-06-10) regardless of the viewer's theme. Setting
 *    data-theme="light" on <html> is the documented override contract of
 *    globals.css (explicit attribute beats the OS media query); the previous
 *    value is restored on unmount so going back to the app doesn't flip the
 *    viewer's theme.
 * 2. The toolbar (hidden on paper via .print-hide) + auto-opening the print
 *    dialog once, shortly after mount — enough delay for fonts/SVG to paint.
 *    The button stays for re-prints after a cancel.
 */
export function PrintChrome({ backHref }: { backHref: string }) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-theme");
    root.setAttribute("data-theme", "light");

    const timer = setTimeout(() => window.print(), 600);

    return () => {
      clearTimeout(timer);
      if (previous === null) root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", previous);
    };
  }, []);

  return (
    <div className="print-hide sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border-subtle bg-surface-card px-6 py-3">
      <Link
        href={backHref}
        className="text-sm text-text-secondary hover:text-text-primary"
      >
        ← Voltar ao relatório
      </Link>
      <button
        type="button"
        onClick={() => window.print()}
        className="rounded-[var(--radius-md)] px-4 py-1.5 text-sm font-medium"
        style={{ background: "var(--sonar-500)", color: "var(--neutral-0)" }}
      >
        Imprimir / Salvar como PDF
      </button>
    </div>
  );
}
