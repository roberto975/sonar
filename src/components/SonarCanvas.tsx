"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

/**
 * Sonar — reactive concentric-wave canvas.
 *
 * Faithful port of the global Sonar canvas from
 * `design-system/showcase.html` (lines 1379-1574), adapted for the
 * `(auth)` route group. The base algorithm is identical: same
 * per-pulse fields, speed (130 px/s), maxR formula
 * (`min(W, H) * 0.85`), alpha curve, line-width formula, ambient
 * pulse cadence (loop with 2.2-4.8s jitter).
 *
 * Adaptations vs the showcase, all justified:
 *
 *   1. Container, not viewport. W and H are the bounds of the
 *      wrapper div (the left panel of the split-screen auth
 *      surface), not window.innerWidth / scrollHeight.
 *
 *   2. Reflection on all four edges (up to 3 bounces). The
 *      showcase reflects only left/right with bounces capped at 1
 *      because its canvas spans the full document height. Our
 *      container is bounded on all sides — top/bottom are
 *      reachable — and the small canvas makes multi-bounce
 *      echoes visible and pleasant. Children reset their `_b_*`
 *      flags so each bounce starts fresh.
 *
 *   3. React lifecycle. useEffect registers RAF, ambient timeouts,
 *      ResizeObserver, click listener, and visibilitychange
 *      listener. Cleanup undoes all of them via a tracked Set so
 *      Strict Mode dev mount/unmount/mount doesn't leak.
 *
 *   4. Visibility-aware pause. document.hidden → cancel RAF +
 *      clear pending timeouts. visible → reset `last` baseline +
 *      restart RAF + schedule ambient loop. Prevents the "burst
 *      on return" symptom that comes from setTimeout-throttled
 *      ambient pulses queueing up in a background tab.
 *
 *   5. No initial seeds. The showcase emits 5 staggered pulses on
 *      mount to populate its full-page canvas immediately. Our
 *      smaller canvas reads better with a quiet first ~2 seconds —
 *      the ambient loop kicks in after 1.8s and the surface feels
 *      meditative rather than busy.
 *
 *   6. Amplified emit with variant. emitPulse("default" |
 *      "success" | "danger") drives a strength-4.5 pulse at the
 *      canvas center in the appropriate color. Driven from
 *      `LoginPage` via `useSonar()` based on submission outcome.
 *
 *   7. Pulse interaction (experimental, behind feature flag).
 *      When two non-interaction pulses' radii intersect, an
 *      interaction child emits at the midpoint — colored
 *      `--sonar-300` (lighter than the brand teal) and flagged
 *      `secondary: true` so its alpha multiplier is the showcase's
 *      0.45 instead of 0.85. Each pair only interacts once,
 *      tracked via a per-pulse `interactedWith` Set of IDs.
 *      Interaction children don't reflect and don't trigger more
 *      interactions, preventing combinatorial explosion. Toggle
 *      via `ENABLE_PULSE_INTERACTION` at the top of the effect.
 *
 * Reduced motion: `prefers-reduced-motion: reduce` gates emit, the
 * RAF loop, the ambient start, and the visibility-resume. The
 * canvas mounts but draws nothing.
 *
 * Scope: the `(auth)` split-screen and the public landing (/). Post-
 * login screens unmount it; dashboards don't ripple.
 *
 * `clickTarget` (landing addition): the click-to-pulse listener
 * normally lives on the container, which only works when clicked
 * content sits INSIDE the container subtree (the auth layout's
 * overlay is pointer-events-none, so clicks reach the container
 * itself). The landing renders the canvas as a page-spanning
 * backdrop BEHIND a sibling content layer — clicks target content in
 * a different subtree and would never reach the container — so
 * `clickTarget="document"` attaches the same listener (same
 * interactive-element guard) to the document. Coordinates still map
 * through the container's rect, which for a page-spanning host
 * yields page-space x/y at any scroll position (rect.top goes
 * negative as you scroll, exactly offsetting clientY).
 */

type PulseVariant = "default" | "success" | "danger";

type SonarHandle = {
  emitPulse: (variant: PulseVariant) => void;
};

const SonarContext = createContext<{
  handleRef: { current: SonarHandle | null };
  emitPulse: (variant: PulseVariant) => void;
}>({
  handleRef: { current: null },
  emitPulse: () => {},
});

export function useSonar() {
  return useContext(SonarContext);
}

export function SonarProvider({ children }: { children: ReactNode }) {
  const handleRef = useRef<SonarHandle | null>(null);

  const emitPulse = useCallback((variant: PulseVariant) => {
    handleRef.current?.emitPulse(variant);
  }, []);

  return (
    <SonarContext.Provider value={{ handleRef, emitPulse }}>
      {children}
    </SonarContext.Provider>
  );
}

type Pulse = {
  id: number;
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  age: number;
  color: string;
  strength: number;
  speed: number;
  bounces: number;
  reflected?: boolean;
  // `secondary: true` halves the alpha multiplier (0.45 vs 0.85)
  // via the showcase's alpha formula — gives interaction children
  // a noticeably softer presence without changing any other field.
  secondary?: boolean;
  // Interaction children: skip reflection and do not trigger more
  // interactions. Prevents the combinatorial explosion that would
  // otherwise happen as A→B emits C, then C interacts with A
  // again, etc.
  isInteractionChild?: boolean;
  // IDs of pulses this one has already interacted with. Keeps
  // each pair to a single emission lifetime — no per-frame retrigger.
  interactedWith: Set<number>;
  // Per-edge reflection flags. Reset to undefined on children so
  // each bounce starts fresh and can re-reflect off any edge.
  _b_left?: boolean;
  _b_right?: boolean;
  _b_top?: boolean;
  _b_bottom?: boolean;
};

type Edge = "left" | "right" | "top" | "bottom";
type FlagKey = "_b_left" | "_b_right" | "_b_top" | "_b_bottom";

export function SonarCanvas({
  clickTarget = "container",
}: {
  clickTarget?: "container" | "document";
} = {}) {
  const { handleRef } = useSonar();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    // Feature flag for the experimental pulse-intersection emit.
    // Set to false to disable interaction children entirely (the
    // rest of the canvas works unchanged); useful for A/B testing
    // the feel of the surface.
    const ENABLE_PULSE_INTERACTION = true;

    // Circuit breaker against reflection-cascade. With bounces=3
    // and 4-edge reflection, a single ambient pulse born near a
    // corner can spawn a tree of 10+ descendants in a couple of
    // seconds. Combined with new ambient pulses being scheduled
    // every 2.2-4.8s and the occasional click or submit, the
    // active count drifts upward until the canvas becomes visual
    // noise. 25 is the ceiling — generous enough that the surface
    // still feels alive during peaks, low enough that the cascade
    // stops compounding. The guard fires at every `pulses.push()`
    // site below: emit, emitInteractionChild, tryReflect. When
    // capped, new pulses are simply dropped; older pulses fade
    // out via the normal lifecycle (`t > 1.05` splice) and room
    // becomes available again within a second or two.
    const MAX_PULSES = 25;

    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    // Backing-store budget. The auth split-screen host is viewport-
    // sized and never comes close; the landing host spans the WHOLE
    // document (1920×6000+ is normal), where a flat dpr of 2 means a
    // ~190MB bitmap — past iOS Safari's canvas area limit, which
    // fails as a silently blank canvas. When the host is that large,
    // trade pixel density for fitting the budget: thin stroked rings
    // are visually indistinguishable at the reduced dpr. Floor 0.75
    // keeps absurdly tall pages legible rather than strictly capped.
    const MAX_BITMAP_PIXELS = 24_000_000;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0;
    let H = 0;
    let pulseIdCounter = 0;
    const pulses: Pulse[] = [];

    const pendingTimeouts = new Set<ReturnType<typeof setTimeout>>();

    function scheduleTimeout(fn: () => void, ms: number) {
      const id = setTimeout(() => {
        pendingTimeouts.delete(id);
        fn();
      }, ms);
      pendingTimeouts.add(id);
      return id;
    }

    function clearPendingTimeouts() {
      for (const id of pendingTimeouts) clearTimeout(id);
      pendingTimeouts.clear();
    }

    function resize() {
      W = container!.clientWidth;
      H = container!.clientHeight;
      const raw = Math.min(window.devicePixelRatio || 1, 2);
      const area = W * H;
      dpr =
        area * raw * raw > MAX_BITMAP_PIXELS
          ? Math.max(0.75, Math.sqrt(MAX_BITMAP_PIXELS / area))
          : raw;
      canvas!.width = W * dpr;
      canvas!.height = H * dpr;
      canvas!.style.width = W + "px";
      canvas!.style.height = H + "px";
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();

    const resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);

    function readCssVar(name: string, fallback: string): string {
      return (
        getComputedStyle(document.documentElement)
          .getPropertyValue(name)
          .trim() || fallback
      );
    }

    function emit(
      x: number,
      y: number,
      color: string | null,
      strength = 3,
    ) {
      if (reduceMotion) return;
      if (pulses.length >= MAX_PULSES) return;
      const baseColor = color || readCssVar("--sonar-500", "#0e7490");
      const screen = Math.min(W, H);
      const maxR = screen * 0.85;
      pulses.push({
        id: pulseIdCounter++,
        x,
        y,
        r: 0,
        maxR,
        life: 0,
        age: 0,
        color: baseColor,
        strength: Math.max(1, strength),
        speed: 130,
        bounces: 0,
        interactedWith: new Set<number>(),
      });
    }

    /**
     * Mudança 4 — interaction-child emit. Smaller maxR (0.6× of
     * normal) so the child fades quickly, softer color via the
     * `secondary` flag's alpha multiplier, isInteractionChild=true
     * to keep it out of further reflections and intersections.
     */
    function emitInteractionChild(x: number, y: number) {
      if (reduceMotion) return;
      if (pulses.length >= MAX_PULSES) return;
      const color = readCssVar("--sonar-300", "#2e8a9c");
      const screen = Math.min(W, H);
      pulses.push({
        id: pulseIdCounter++,
        x,
        y,
        r: 0,
        maxR: screen * 0.85 * 0.6,
        life: 0,
        age: 0,
        color,
        strength: 0.6,
        speed: 130,
        bounces: 0,
        interactedWith: new Set<number>(),
        isInteractionChild: true,
        secondary: true,
      });
    }

    function tryReflect(p: Pulse) {
      // Interaction children never reflect — would compound the
      // visual noise around the original interaction point.
      if (p.isInteractionChild) return;
      // Up to 3 bounces total per lineage. The original showcase
      // capped at 1 because reflections in a full-page canvas felt
      // overdone; in our smaller container 3 echoes read as
      // "this surface has depth", not as cacophony.
      if (p.bounces >= 3) return;
      const margin = 4;
      const checks: Array<{
        edge: Edge;
        reach: number;
        flagKey: FlagKey;
      }> = [
        { edge: "left", reach: p.x, flagKey: "_b_left" },
        { edge: "right", reach: W - p.x, flagKey: "_b_right" },
        { edge: "top", reach: p.y, flagKey: "_b_top" },
        { edge: "bottom", reach: H - p.y, flagKey: "_b_bottom" },
      ];
      for (const c of checks) {
        if (p.r >= c.reach + margin && !p[c.flagKey]) {
          // Circuit breaker — if we're at the global cap, abort
          // the whole tryReflect for this pulse this frame. The
          // edge's `_b_*` flag stays false, so the parent will
          // re-check next frame when room may have opened up.
          if (pulses.length >= MAX_PULSES) return;
          p[c.flagKey] = true;
          let mx = p.x;
          let my = p.y;
          if (c.edge === "left") mx = -p.x;
          else if (c.edge === "right") mx = 2 * W - p.x;
          else if (c.edge === "top") my = -p.y;
          else if (c.edge === "bottom") my = 2 * H - p.y;
          pulses.push({
            id: pulseIdCounter++,
            x: mx,
            y: my,
            r: p.r,
            maxR: p.maxR * 0.85,
            life: 0,
            age: p.age,
            color: p.color,
            strength: p.strength * 0.55,
            speed: p.speed * 0.95,
            bounces: p.bounces + 1,
            reflected: true,
            // Fresh interaction set so the reflected child is
            // free to interact with everything; the parent's
            // history doesn't shadow.
            interactedWith: new Set<number>(),
            // Per-edge flags intentionally omitted — child starts
            // fresh and can reflect off any of its four walls.
          });
          p.bounces += 1;
        }
      }
    }

    /**
     * O(n²) over active pulses, but n is small (<~20 in steady
     * state), so this is trivially cheap. Two non-interaction
     * pulses' radii touching produce one interaction child at
     * their midpoint, recorded so the pair never re-triggers.
     */
    function detectAndEmitInteractions() {
      if (!ENABLE_PULSE_INTERACTION) return;
      for (let i = 0; i < pulses.length; i++) {
        const a = pulses[i];
        if (!a || a.isInteractionChild) continue;
        for (let j = i + 1; j < pulses.length; j++) {
          const b = pulses[j];
          if (!b || b.isInteractionChild) continue;
          if (a.interactedWith.has(b.id)) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          // Two circles intersect when |r1 - r2| <= dist <= r1 + r2.
          if (
            Math.abs(a.r - b.r) <= dist &&
            dist <= a.r + b.r
          ) {
            a.interactedWith.add(b.id);
            b.interactedWith.add(a.id);
            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;
            // Skip when the midpoint lands offscreen — common when
            // a normal pulse is intersecting with its reflected
            // sibling (mirrored across the wall). The mark above
            // still records the interaction so we don't keep
            // checking the same pair every frame.
            if (midX < 0 || midX > W || midY < 0 || midY > H) continue;
            emitInteractionChild(midX, midY);
          }
        }
      }
    }

    let rafId: number | null = null;
    let last = performance.now();

    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      ctx!.clearRect(0, 0, W, H);

      // Detect before drawing so interaction children spawned this
      // frame render this frame too — no perceptual lag.
      detectAndEmitInteractions();

      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        if (!p) continue;
        p.age += dt;
        p.r += p.speed * dt;

        const t = p.r / p.maxR;
        const alpha =
          Math.max(0, 1 - t) *
          (p.reflected ? 0.55 : 1) *
          (p.secondary ? 0.45 : 0.85);

        if (t > 1.05) {
          pulses.splice(i, 1);
          continue;
        }

        tryReflect(p);

        if (p.r <= 0) continue;

        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx!.strokeStyle = `color-mix(in oklab, ${p.color} ${Math.round(
          alpha * 100,
        )}%, transparent)`;
        ctx!.lineWidth =
          (p.reflected ? 0.8 : 1.2) * Math.max(0.4, p.strength / 3);
        try {
          ctx!.stroke();
        } catch {
          ctx!.strokeStyle = p.color;
          ctx!.globalAlpha = alpha;
          ctx!.stroke();
          ctx!.globalAlpha = 1;
        }
      }

      rafId = requestAnimationFrame(frame);
    }

    function startRendering() {
      if (rafId !== null || reduceMotion) return;
      last = performance.now();
      rafId = requestAnimationFrame(frame);
    }

    function stopRendering() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function scheduleAmbientLoop() {
      if (reduceMotion) return;
      function tick() {
        const x = W * (0.15 + Math.random() * 0.7);
        const y = (0.05 + Math.random() * 0.9) * H;
        emit(x, y, null, 1.0 + Math.random() * 0.6);
        scheduleTimeout(tick, 2200 + Math.random() * 2600);
      }
      // First ambient pulse arrives ~1.8s after mount, giving the
      // surface a quiet beat to settle. Mudança 1 (no initial
      // seeds) extends that quiet period intentionally.
      scheduleTimeout(tick, 1800);
    }

    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, a")) return;
      const rect = container!.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      emit(x, y, null, 1.3);
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        stopRendering();
        clearPendingTimeouts();
      } else {
        scheduleAmbientLoop();
        startRendering();
      }
    }

    // `handleClick` reads coordinates off the CONTAINER's rect either
    // way — for the landing's fixed inset-0 host that rect IS the
    // viewport, so document-level clientX/Y map 1:1.
    const clickHost: HTMLElement | Document =
      clickTarget === "document" ? document : container;

    startRendering();
    scheduleAmbientLoop();
    clickHost.addEventListener("click", handleClick as EventListener, true);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    handleRef.current = {
      emitPulse: (variant) => {
        let color: string;
        if (variant === "success") {
          color = readCssVar("--color-success", "#3a8a6b");
        } else if (variant === "danger") {
          color = readCssVar("--color-danger", "#d05a52");
        } else {
          color = readCssVar("--sonar-500", "#0e7490");
        }
        emit(W / 2, H / 2, color, 4.5);
      },
    };

    return () => {
      stopRendering();
      clearPendingTimeouts();
      resizeObserver.disconnect();
      clickHost.removeEventListener(
        "click",
        handleClick as EventListener,
        true,
      );
      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );
      handleRef.current = null;
    };
  }, [handleRef, clickTarget]);

  return (
    <div ref={containerRef} className="absolute inset-0" aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="sonar-canvas pointer-events-none absolute inset-0"
      />
    </div>
  );
}
