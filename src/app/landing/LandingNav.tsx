import Link from "next/link";

import { ThemeToggle } from "@/components/topbar/ThemeToggle";
import { TopbarBrand } from "@/components/topbar/TopbarBrand";
import type { Theme } from "@/lib/theme/cookie";

import { AnchorLink } from "./AnchorLink";

/**
 * Landing top bar. Reuses the app's `.topnav` glass shell, the
 * animated TopbarBrand and the same ThemeToggle + cookie the
 * authenticated app uses — toggling here persists for the session
 * the visitor opens after logging in (same `sonar_theme` cookie,
 * same domain).
 *
 * Section links are plain in-page anchors (AnchorLink adds smooth
 * scroll); they hide below md where scrolling reaches everything
 * anyway. "Entrar" is the only route navigation.
 */
const SECTIONS = [
  { href: "#como-funciona", label: "Como funciona" },
  { href: "#relatorios", label: "Relatórios" },
  { href: "#para-quem", label: "Para quem" },
  { href: "#precos", label: "Preços" },
  { href: "#contato", label: "Contato" },
] as const;

export function LandingNav({ theme }: { theme: Theme | null }) {
  return (
    <header className="topnav">
      <div className="topnav-inner">
        <TopbarBrand href="/" />

        <nav
          aria-label="Seções da página"
          className="hidden items-center justify-center gap-6 md:flex"
        >
          {SECTIONS.map((section) => (
            <AnchorLink
              key={section.href}
              href={section.href}
              className="text-sm text-text-secondary transition-colors hover:text-text-primary"
            >
              {section.label}
            </AnchorLink>
          ))}
        </nav>

        <div className="flex items-center gap-[var(--space-3)]">
          <ThemeToggle currentTheme={theme} />
          <Link
            href="/login"
            className="rounded-[var(--radius-md)] bg-sonar-500 px-4 py-2 text-sm font-medium text-text-on-accent hover:bg-sonar-700"
            style={{
              transition:
                "background-color var(--duration-fast) var(--ease-out-water)",
            }}
          >
            Entrar
          </Link>
        </div>
      </div>
    </header>
  );
}
