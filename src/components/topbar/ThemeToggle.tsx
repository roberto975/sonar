"use client";

import { useState, useSyncExternalStore, useTransition } from "react";

import { setThemeAction } from "@/lib/theme/actions";
import type { Theme } from "@/lib/theme/cookie";

/**
 * Subscribe to the OS color-scheme preference the SSR-safe way.
 * `useSyncExternalStore` is the React primitive for reading a
 * browser store (here `matchMedia`) without setState-in-effect: the
 * server snapshot is a stable `false` ("light"), so SSR and the
 * first client render agree; the client then reads the real value
 * and live-updates if the OS theme changes mid-session.
 */
const PREFERS_DARK = "(prefers-color-scheme: dark)";

function subscribeOsTheme(onChange: () => void): () => void {
  const mql = window.matchMedia(PREFERS_DARK);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function useOsPrefersDark(): boolean {
  return useSyncExternalStore(
    subscribeOsTheme,
    () => window.matchMedia(PREFERS_DARK).matches,
    () => false,
  );
}

/**
 * Light/dark toggle. Mirrors the design system's `.theme-toggle`
 * (showcase lines 167-173 + the `tpulse` ripple), but persistence is
 * a cookie + server action instead of the showcase's localStorage —
 * so the choice is applied server-side in the root layout with no
 * first-paint flash.
 *
 * `currentTheme` is the cookie value read on the server:
 *   - "light" / "dark": explicit choice; icon reflects it directly.
 *   - null: no cookie yet → effective theme follows the OS. We only
 *     learn the OS preference on the client (`matchMedia`), so the
 *     icon is resolved AFTER mount to avoid a hydration mismatch
 *     (server can't know the OS): pre-mount we render the stable
 *     "light" assumption, then correct it in an effect. The toggle's
 *     job is only the icon here — behavior is unaffected.
 *
 * Clicking always writes an EXPLICIT cookie (light or dark), which
 * from then on wins over the OS (see globals.css lines 110-122).
 */
export function ThemeToggle({ currentTheme }: { currentTheme: Theme | null }) {
  const [pulsing, setPulsing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const osPrefersDark = useOsPrefersDark();

  // Effective theme: an explicit cookie wins; otherwise follow the
  // OS. The server snapshot is "light" (osPrefersDark === false), so
  // SSR and first client render match before the real value resolves.
  const effective: Theme = currentTheme
    ? currentTheme
    : osPrefersDark
      ? "dark"
      : "light";

  const target: Theme = effective === "dark" ? "light" : "dark";

  function handleClick() {
    setPulsing(true);
    window.setTimeout(() => setPulsing(false), 750);
    startTransition(() => {
      void setThemeAction(target);
    });
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isPending}
      aria-label={
        target === "dark" ? "Mudar para tema escuro" : "Mudar para tema claro"
      }
      className={`theme-toggle${pulsing ? " pulsing" : ""}`}
    >
      {effective === "dark" ? <MoonIcon /> : <SunIcon />}
      <span className="pulse" aria-hidden="true" />
    </button>
  );
}

/* 16px inline icons, currentColor — the codebase uses inline SVG
   everywhere (no icon library); the showcase used lucide sun/moon. */

function SunIcon() {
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
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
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
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}
