"use client";

import type { ReactNode } from "react";

/**
 * In-page anchor with smooth scrolling, scoped to the landing.
 * Deliberately NOT `html { scroll-behavior: smooth }` in globals —
 * that would also animate the app's route-change scroll resets.
 * Falls back to the native jump when the target is missing and to an
 * instant jump under prefers-reduced-motion.
 */
export function AnchorLink({
  href,
  children,
  className,
  style,
}: {
  /** Must be a #fragment pointing at a section id on this page. */
  href: `#${string}`;
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  function handleClick(event: React.MouseEvent<HTMLAnchorElement>) {
    const target = document.querySelector(href);
    if (!target) return; // native jump (no-op) — nothing to scroll to
    event.preventDefault();
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    // Keep the fragment in the URL like a native anchor would.
    history.replaceState(null, "", href);
  }

  return (
    <a href={href} onClick={handleClick} className={className} style={style}>
      {children}
    </a>
  );
}
