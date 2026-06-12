"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Scroll-reveal wrapper for the landing sections: children fade/slide
 * in the first time they enter the viewport ("o usuário rola e a
 * página se transforma"). The animation itself is pure CSS
 * (.landing-reveal in globals.css) — this component only flips the
 * data attribute, so prefers-reduced-motion users get instant
 * appearance via the global motion kill-switch, and a JS failure
 * degrades to the noscript fallback the page injects.
 *
 * One-shot by design: the observer disconnects after the first
 * intersection so scrolling back up never re-hides content.
 */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  /** Stagger (ms) for siblings revealed by the same scroll. */
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      // Fire when ~15% of the block is visible — early enough that the
      // motion reads as a welcome, late enough that it's actually seen.
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-revealed={revealed || undefined}
      className={`landing-reveal${className ? ` ${className}` : ""}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}
