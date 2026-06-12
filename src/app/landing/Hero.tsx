import { SonarCanvas, SonarProvider } from "@/components/SonarCanvas";

import { AnchorLink } from "./AnchorLink";

/**
 * Landing hero: the big Sonar identity — animated concentric-ring
 * mark (the TopbarBrand SVG scaled up via .logo-mark-hero) + the
 * wordmark at --wordmark-landing-fs — layered over the same
 * interactive pulse canvas the login screen uses. Clicking anywhere
 * in the hero ripples a pulse (the canvas's own listener; buttons
 * and links are excluded by its `closest()` guard).
 *
 * Tagline split per Roberto's spec: "Avaliação 360." on one line,
 * "Anonimato auditável." below it — the second line carries the
 * brand accent because it IS the differentiator.
 */
export function Hero() {
  return (
    <SonarProvider>
      <section className="relative flex min-h-[calc(100vh-67px)] items-center justify-center overflow-hidden bg-surface-shallow px-6">
        <SonarCanvas />

        <div className="pointer-events-none relative z-10 flex flex-col items-center gap-8 py-20 text-center">
          <svg
            className="logo-mark logo-mark-hero text-sonar-500"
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

          <div className="flex flex-col items-center gap-4">
            <h1
              className="font-extrabold text-text-primary"
              style={{
                fontSize: "var(--wordmark-landing-fs)",
                letterSpacing: "-0.02em",
                lineHeight: 1,
              }}
            >
              Sonar
            </h1>
            <p
              className="font-semibold leading-tight text-text-primary"
              style={{ fontSize: "clamp(22px, 3.4vw, 36px)" }}
            >
              Avaliação 360.
              <br />
              <span className="text-sonar-500">Anonimato auditável.</span>
            </p>
            <p className="max-w-xl text-base text-text-secondary">
              Feedback honesto só existe quando ninguém precisa confiar em
              promessa. O Sonar é código aberto: qualquer pessoa pode
              verificar que as respostas não têm dono.
            </p>
          </div>

          <div className="pointer-events-auto flex flex-col items-center gap-3 sm:flex-row">
            <AnchorLink
              href="#contato"
              className="inline-flex items-center justify-center rounded-[var(--radius-md)] bg-sonar-500 px-6 font-medium text-text-on-accent hover:bg-sonar-700"
              style={{
                height: "var(--btn-lg-height)",
                transition:
                  "background-color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              Quero na minha empresa
            </AnchorLink>
            <AnchorLink
              href="#como-funciona"
              className="inline-flex items-center justify-center rounded-[var(--radius-md)] border border-border-default bg-surface-card px-6 font-medium text-text-primary hover:border-sonar-500"
              style={{
                height: "var(--btn-lg-height)",
                transition:
                  "border-color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              Como funciona
            </AnchorLink>
          </div>
        </div>
      </section>
    </SonarProvider>
  );
}
