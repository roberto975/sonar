"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Thin progress bar pinned to the top of the viewport, shown while
 * an internal navigation is in flight.
 *
 * App Router doesn't expose a "router is navigating" hook, so we use
 * two signals:
 *   - Start: a click anywhere on an internal `<a>` (event delegation).
 *     We filter out new-tab modifiers, target=_blank, external/hash/
 *     mailto links, and same-pathname clicks so the bar only fires on
 *     real navigations.
 *   - Finish: `usePathname()` / `useSearchParams()` change — RSC has
 *     finished hydrating the new route.
 *
 * The width animates with `requestAnimationFrame` while `running`,
 * easing toward 90% so a slow page never looks "stuck at the end".
 * The jump to 100% happens only when the route actually swaps.
 */
export function TopProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);

  // Start: intercept link clicks.
  //
  // We listen in the CAPTURE phase. Next's `<Link>` calls
  // `preventDefault()` on the click in its own (bubble-phase)
  // handler to swap to client-side navigation — a bubble-phase
  // listener here would always see `defaultPrevented === true` and
  // skip every internal link, which is exactly the bug that made
  // the bar invisible. Capture runs on the way down, before any
  // descendant handler has had a chance to cancel the event.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      if (anchor.getAttribute("target") === "_blank") return;
      if (
        href.startsWith("#") ||
        href.startsWith("mailto:") ||
        href.startsWith("tel:") ||
        /^https?:\/\//.test(href)
      ) {
        return;
      }
      // Same path → no navigation will happen, skip the bar
      const targetPath = href.split("?")[0]?.split("#")[0];
      if (targetPath === pathname) return;

      setProgress(8);
      setRunning(true);
    }
    document.addEventListener("click", onClick, { capture: true });
    return () =>
      document.removeEventListener("click", onClick, { capture: true });
  }, [pathname]);

  // Animate width while running. Single rAF loop driven by `running`.
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    function tick(now: number) {
      const dt = Math.min(now - last, 100);
      last = now;
      setProgress((p) => (p >= 90 ? p : Math.min(90, p + (90 - p) * (dt / 1000) * 0.8)));
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  // Finish: pathname/search changed → route committed. Snap to 100,
  // wait for the fade-out transition, then reset. Scheduling both
  // state writes via setTimeout keeps the effect body free of sync
  // setState calls (react-hooks/set-state-in-effect) and also lets
  // the route render commit before the bar's finish animation
  // starts, which is what we want visually anyway.
  useEffect(() => {
    if (!running) return;
    const snap = window.setTimeout(() => setProgress(100), 0);
    const stop = window.setTimeout(() => setRunning(false), 1);
    const reset = window.setTimeout(() => setProgress(0), 220);
    return () => {
      window.clearTimeout(snap);
      window.clearTimeout(stop);
      window.clearTimeout(reset);
    };
    // We deliberately omit `running` from deps: this effect should
    // only fire on a real route change, not on the `setRunning(false)`
    // that this effect itself triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams]);

  const finishing = progress >= 100;
  const visible = progress > 0;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px]"
    >
      <div
        className="h-full bg-sonar-500"
        style={{
          width: `${progress}%`,
          opacity: visible ? 1 : 0,
          transition: finishing
            ? "width 180ms ease-out, opacity 180ms ease-out 80ms"
            : "opacity 120ms ease-out",
          boxShadow: visible
            ? "0 0 8px color-mix(in oklab, var(--sonar-500) 60%, transparent)"
            : "none",
        }}
      />
    </div>
  );
}
