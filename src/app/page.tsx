import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { SonarCanvas, SonarProvider } from "@/components/SonarCanvas";
import { getThemeCookie } from "@/lib/theme/cookie";

import { Contact } from "./landing/Contact";
import { LandingFooter } from "./landing/Footer";
import { ForCompanies } from "./landing/ForCompanies";
import { Hero } from "./landing/Hero";
import { HowItWorks } from "./landing/HowItWorks";
import { LandingNav } from "./landing/LandingNav";
import { Pricing } from "./landing/Pricing";
import { Reports } from "./landing/Reports";

/**
 * Root route — the public landing page (Sprint 4).
 *
 * Authenticated users still get the role-aware bounce this route
 * always did (member → /dashboard, admin/super_admin → /admin):
 * app.usesonar.com.br is the app's own domain, and someone with a
 * session typing the bare URL wants their dashboard, not marketing.
 * Anonymous visitors get the landing — `/` is excluded from the
 * proxy matcher (src/proxy.ts) exactly for this.
 *
 * Everything below the fold reveals on scroll (Reveal.tsx). The
 * <noscript> style un-hides the reveal-wrapped content when JS is
 * off — a marketing page must never be blank for a crawler or a
 * hardened browser.
 */
export const metadata: Metadata = {
  title: "Sonar — Avaliação 360 com anonimato auditável",
  description:
    "Plataforma open source de avaliação 360 operada por terceira parte independente. As respostas não têm dono: qualquer pessoa pode auditar o código, o schema e o pipeline de anonimato.",
};

export default async function RootPage() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "member" ? "/dashboard" : "/admin");
  }

  const theme = await getThemeCookie();

  return (
    <SonarProvider>
      {/* Relative host = the WHOLE document. SonarCanvas's own
          container is absolute inset-0, so the pulse field spans the
          full page height (Roberto, 2026-06-12 — not a fixed viewport
          layer: pulses live in page space and scroll with the
          content, like the design-system showcase). Ambient pulses
          spawn across the entire height; clickTarget="document" keeps
          click-to-pulse working from the sibling content layer, with
          coordinates mapped into page space via the container rect.
          The canvas resize logic budgets the bitmap so a 6000px-tall
          host stays within mobile canvas limits. */}
      <div className="relative flex min-h-screen flex-col">
        <noscript>
          <style>{`.landing-reveal{opacity:1;transform:none}`}</style>
        </noscript>

        <SonarCanvas clickTarget="document" />

        <div className="relative z-10 flex min-h-screen flex-col">
          <LandingNav theme={theme} />

          <main className="flex-1">
            <Hero />
            <HowItWorks />
            <Reports />
            <ForCompanies />
            <Pricing />
            <Contact />
          </main>

          <LandingFooter />
        </div>
      </div>
    </SonarProvider>
  );
}
