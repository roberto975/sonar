"use client";

/**
 * Admin sidebar navigation — a real menu rail (not a floating card).
 * The bordered surface + full-height framing is owned by the layout's
 * <aside> (desktop) / drawer panel (mobile); this component is just
 * the link list, so it drops into both without double-framing.
 *
 * Styling is Tailwind utilities + var() tokens (no globals.css
 * classes, no deps), matching funcionarios/LoginContent. Active item
 * is tinted sonar-50 / sonar-700 (the showcase's active treatment).
 * Icons are inline SVG (the codebase convention — see ThemeToggle).
 *
 * "Home" resolves by role, decided server-side and passed as
 * `homeHref`: admin/super_admin → /admin (painel), member →
 * /dashboard. It uses exact-match highlighting so it doesn't light
 * up on the deeper /admin/* pages.
 *
 * Client component: active state comes from usePathname(). Reused by
 * the desktop aside and the mobile drawer; `onNavigate` lets the
 * drawer close on navigation.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  // Exact-match highlight (no prefix match) — for index routes like
  // Home (/admin) that would otherwise stay active on every child.
  exact?: boolean;
};

function IconHome() {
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
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
      <path d="M9.5 21v-6h5v6" />
    </svg>
  );
}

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

function IconListChecks() {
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
      <path d="m3 17 2 2 4-4" />
      <path d="m3 7 2 2 4-4" />
      <path d="M13 6h8M13 12h8M13 18h8" />
    </svg>
  );
}

function IconList() {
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
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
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

function isActive(pathname: string, href: string, exact?: boolean): boolean {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminNav({
  homeHref,
  onNavigate,
}: {
  homeHref: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  const items: NavItem[] = [
    { href: homeHref, label: "Home", icon: <IconHome />, exact: true },
    // Order mirrors the survey-setup fill sequence: Funcionários →
    // Categorias de Avaliadores → Seções → Perguntas → Configs (you
    // define sections before the questions that live in them). Only the
    // screens that exist are listed; future items slot into place.
    { href: "/admin/funcionarios", label: "Funcionários", icon: <IconUsers /> },
    {
      href: "/admin/evaluator-role-categories",
      label: "Categorias de Avaliadores",
      icon: <IconLayers />,
    },
    { href: "/admin/sections", label: "Seções", icon: <IconList /> },
    { href: "/admin/questions", label: "Perguntas", icon: <IconListChecks /> },
  ];

  return (
    <nav aria-label="Navegação do admin" className="flex flex-col gap-0.5 p-3">
      {items.map((item) => {
        const active = isActive(pathname, item.href, item.exact);
        return (
          <Link
            key={item.label}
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
