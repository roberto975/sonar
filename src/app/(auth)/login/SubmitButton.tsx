"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * Form submit button.
 *
 * Reflects the action's pending state (text + design-system sonar
 * spinner) via React's `useFormStatus()`. Marked `"use client"`
 * because the hook only works in the browser.
 *
 * Visual: `.btn-primary` + `.btn-lg` from
 * `design-system/showcase.html`. Background `--sonar-500`, hover
 * `--sonar-700`, active `translate-y-[0.5px]` micro-shift (matches
 * `.btn:active`), transitions via `--duration-fast` and
 * `--ease-out-water`. Height pinned to `--btn-lg-height` so future
 * redesigns of the large button propagate without grep.
 *
 * Loading state shows the three-ring sonar spinner from the
 * showcase (`.sonar-spin`) followed by "Entrando...". The keyframes
 * (`spin`) and the spinner geometry mirror the design system
 * exactly — three nested rings, durations 1s / 1.6s / 0.8s, middle
 * ring reverses direction, opacities 0.85 / 0.6 / 0.4.
 *
 * Does NOT trigger the Sonar canvas pulse on click. The decision
 * to emit (and the variant — success / danger) lives in
 * `LoginPage`, gated by the submission outcome via
 * `useActionState`. Triggering the pulse here would make it fire
 * even on client-side validation failures (when the form never
 * reaches the server); deferring to the action result keeps the
 * visual feedback synchronized with the actual auth verdict.
 *
 * Inline `style={}` for `height` / `transition` carries the
 * design-system tokens that don't have a Tailwind utility; typography
 * comes from `text-base` (bound to `--text-base` via `@theme inline`).
 */
/**
 * `loading` is an extra-pending override controlled by the parent.
 * `useFormStatus.pending` flips back to `false` the instant the
 * server action resolves — but on success we still need to render
 * "Entrando..." while `router.push` swaps the route, otherwise the
 * button flickers back to "Entrar" for a frame before the next page
 * paints. The parent (LoginContent) passes `loading=true` from the
 * moment it sees `status: "success"` until the navigation commits.
 */
export function SubmitButton({
  children,
  loading = false,
}: {
  children: ReactNode;
  loading?: boolean;
}) {
  const { pending } = useFormStatus();
  const showSpinner = pending || loading;

  return (
    <button
      type="submit"
      disabled={showSpinner}
      className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-sonar-500 px-5 text-base font-medium text-text-on-accent hover:bg-sonar-700 active:translate-y-[0.5px] disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        height: "var(--btn-lg-height)",
        transition:
          "background-color var(--duration-fast) var(--ease-out-water), transform var(--duration-fast) var(--ease-out-water)",
      }}
    >
      {showSpinner ? (
        <>
          <SonarSpinner />
          Entrando...
        </>
      ) : (
        children
      )}
    </button>
  );
}

/**
 * Three-ring loading spinner, ported from `.sonar-spin` in the
 * design-system showcase. Each ring uses the same `spin` keyframes
 * but with its own duration and (for the middle ring) a reversed
 * direction. The "C-shape" stroke (top arc only) is achieved by
 * making three of the four borders transparent — same trick as the
 * showcase.
 */
function SonarSpinner() {
  return (
    <span
      aria-hidden="true"
      className="relative inline-block h-4 w-4 flex-shrink-0"
    >
      <span
        className="absolute inset-0 rounded-full"
        style={{
          border: "1.5px solid currentColor",
          borderRightColor: "transparent",
          borderBottomColor: "transparent",
          borderLeftColor: "transparent",
          opacity: 0.85,
          animation: "spin 1s linear infinite",
        }}
      />
      <span
        className="absolute rounded-full"
        style={{
          inset: "3px",
          border: "1.5px solid currentColor",
          borderRightColor: "transparent",
          borderBottomColor: "transparent",
          borderLeftColor: "transparent",
          opacity: 0.6,
          animation: "spin 1.6s linear infinite reverse",
        }}
      />
      <span
        className="absolute rounded-full"
        style={{
          inset: "6px",
          border: "1.5px solid currentColor",
          borderRightColor: "transparent",
          borderBottomColor: "transparent",
          borderLeftColor: "transparent",
          opacity: 0.4,
          animation: "spin 0.8s linear infinite",
        }}
      />
    </span>
  );
}
