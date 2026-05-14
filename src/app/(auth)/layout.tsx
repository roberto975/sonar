import type { ReactNode } from "react";

import { SonarCanvas, SonarProvider } from "@/components/SonarCanvas";

/**
 * Public route group layout: split-screen identity surface for
 * /login (and the future /onboarding).
 *
 * Desktop (>= lg): 60/40 split. Left panel hosts the brand identity
 * (wordmark "Sonar" + tagline "Avaliação 360 anônima.") layered
 * over the interactive pulse canvas. Right panel hosts the form
 * with a slight `--surface-card` lift so it reads as "the side
 * where you act" against the ambient left.
 *
 * Mobile (< lg): vertical stack. Identity strip on top (compact,
 * ~260px tall) so the form has the rest of the viewport.
 *
 * Click anywhere on the left panel ripples a pulse from that
 * coordinate. The submit button at the right ripples an amplified
 * pulse from the canvas center. Both flow through `PulseProvider`,
 * which wraps the whole layout so the right-side button can reach
 * the left-side canvas through React context without lifting
 * refs across the tree.
 *
 * Permissive: no `getCompanyContext()` here. The proxy's matcher
 * already excludes `/login`; pages under this group are reachable
 * without a session. Auth gating happens in `(app)` and `admin`
 * layouts.
 *
 * Note: inline `style={{ fontSize: "var(--text-*)" }}` on the
 * wordmark / tagline is deliberate. See header in
 * `src/app/(auth)/login/page.tsx` for the full rationale; short
 * version: Tailwind v4's `text-*` utilities don't currently match
 * our `--text-*` tokens because the family isn't bound in
 * `@theme inline` (tracked in TODO.md).
 */
export default function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <SonarProvider>
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* LEFT — identity + interactive Sonar canvas. */}
        <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden bg-surface-shallow px-8 py-12 lg:min-h-screen lg:w-3/5 lg:px-12">
          <SonarCanvas />

          {/* Wordmark + tagline overlay. `pointer-events-none` so
              clicks pass through to the canvas underneath; the
              entire left panel is interactive, including under
              the type. */}
          <div className="pointer-events-none relative z-10 flex flex-col items-center text-center lg:items-start lg:text-left">
            <h1
              // font-extrabold = 800 — Inter is loaded with that
              // weight in the root layout for exactly this use.
              // Hero font-size scales via clamp() in
              // --wordmark-hero-fs (globals.css).
              className="font-extrabold text-text-primary"
              style={{
                fontSize: "var(--wordmark-hero-fs)",
                letterSpacing: "-0.02em",
                lineHeight: 1,
              }}
            >
              Sonar
            </h1>
            <p
              className="mt-4 text-text-secondary"
              style={{
                fontSize: "var(--text-lg)",
              }}
            >
              Avaliação 360 anônima.
            </p>
          </div>
        </div>

        {/* RIGHT — form. `--surface-card` for the slight lift
            against the left panel's `--surface-shallow`. */}
        <div className="flex flex-1 items-center justify-center bg-surface-card px-6 py-10 lg:w-2/5 lg:px-12 lg:py-0">
          <main className="w-full max-w-sm">{children}</main>
        </div>
      </div>
    </SonarProvider>
  );
}
