import Link from "next/link";

/**
 * Top-bar brand: the animated Sonar mark + wordmark, linking home.
 *
 * Mirrors the design system's nav-context brand verbatim
 * (design-system/showcase.html: `.logo-mark` lines 154-162,
 * `.wordmark` line 163, markup lines 498-505) — NOT the favicon
 * (src/app/icon.svg) and NOT the login hero wordmark. Three
 * different contexts:
 *   - favicon: static 16px for browser tabs;
 *   - login hero: 800-weight clamp(36-56px) splash;
 *   - this: 28px animated mark + 17px/600 wordmark for authenticated
 *     navigation.
 * Per CLAUDE.md §9 the showcase is the single source, not
 * inspiration — the pulse timing, ring radii and stroke widths are
 * copied, not approximated. The `.logo-mark` / `.lr` / `.wordmark`
 * classes and the `logoPulse` keyframe live in globals.css (same
 * additive "mirror of design-system" precedent as `.sonar-canvas`
 * and `@keyframes spin`).
 *
 * Server Component: a `<Link>` with no interactivity beyond CSS
 * hover. `href` is resolved by the caller from the session role
 * (member → /dashboard, admin/super_admin → /admin).
 *
 * `currentColor` on every circle so the mark inherits the themed
 * accent: `.logo-mark` sets `color: var(--sonar-500)`, which tracks
 * the data-theme swap reactively.
 */
export function TopbarBrand({ href }: { href: string }) {
  return (
    <Link
      href={href}
      aria-label="Sonar — início"
      className="flex items-center gap-3 text-text-primary no-underline transition-opacity duration-150 hover:opacity-80"
    >
      <svg
        className="logo-mark text-sonar-500"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <circle
          className="lr"
          cx="16"
          cy="16"
          r="13"
          stroke="currentColor"
          strokeWidth="1"
          opacity="0.25"
          style={{ "--o": 0.25 } as React.CSSProperties}
        />
        <circle
          className="lr"
          cx="16"
          cy="16"
          r="9"
          stroke="currentColor"
          strokeWidth="1.25"
          opacity="0.5"
          style={{ "--o": 0.5 } as React.CSSProperties}
        />
        <circle
          className="lr"
          cx="16"
          cy="16"
          r="5"
          stroke="currentColor"
          strokeWidth="1.5"
          opacity="0.85"
          style={{ "--o": 0.85 } as React.CSSProperties}
        />
        <circle cx="16" cy="16" r="2.2" fill="currentColor" />
      </svg>
      <span className="wordmark">Sonar</span>
    </Link>
  );
}
