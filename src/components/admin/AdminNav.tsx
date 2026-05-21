"use client";

/**
 * Admin sidebar navigation — mirrors the design-system showcase
 * `.sidebar` (showcase.html lines 369-373 + 854-864): a rounded,
 * bordered surface-card holding nav links, active item tinted
 * sonar-50 / sonar-700. Reproduced with Tailwind utilities + var()
 * tokens (no new globals.css classes), the same styling discipline
 * as funcionarios and LoginContent.
 *
 * Icons are inline SVG (15px, currentColor) — the codebase's
 * established convention (see ThemeToggle.tsx: "the codebase uses
 * inline SVG everywhere, no icon library"). Glyphs mirror the
 * showcase's lucide `users` / `layers`.
 *
 * Client component because the active item is derived from
 * usePathname(). Reused by both the desktop aside and the mobile
 * drawer; `onNavigate` lets the drawer close on navigation.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type NavItem = { href: string; label: string; icon: ReactNode };

function IconUsers() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function IconLayers() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m12 2 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 17l9 5 9-5" />
    </svg>
  );
}

const NAV_ITEMS: NavItem[] = [
  { href: "/admin/funcionarios", label: "Funcionários", icon: <IconUsers /> },
  {
    href: "/admin/evaluator-role-categories",
    label: "Categorias de Avaliadores",
    icon: <IconLayers />,
  },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navegação do admin"
      className="flex flex-col gap-0.5 rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-3"
    >
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "flex items-center gap-2.5 rounded-[var(--radius-sm)] bg-sonar-50 px-2.5 py-2 font-medium text-sonar-700"
                : "flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-text-secondary transition-colors hover:bg-neutral-100 hover:text-text-primary"
            }
            style={{ fontSize: "var(--text-sm)" }}
          >
            {item.icon}
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
