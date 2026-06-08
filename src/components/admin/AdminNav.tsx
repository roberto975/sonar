"use client";

/**
 * Admin sidebar navigation — a real menu rail (not a floating card).
 * The bordered surface + full-height framing is owned by the layout's
 * <aside> (desktop) / drawer panel (mobile); this component is just
 * the link list, so it drops into both without double-framing.
 *
 * Styling is Tailwind utilities + var() tokens (no globals.css
 * classes, no deps), matching colaboradores/LoginContent. Active item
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

function IconScale() {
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
      <rect x="3" y="8" width="18" height="8" rx="1.5" />
      <path d="M7.5 8v3M12 8v4M16.5 8v3" />
    </svg>
  );
}

function IconClipboard() {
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
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M8 12h8M8 16h5" />
    </svg>
  );
}

function IconCycle() {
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
      <path d="M21 12a9 9 0 1 1-3.5-7.1" />
      <path d="M21 4v5h-5" />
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
  collapsible = false,
}: {
  homeHref: string;
  onNavigate?: () => void;
  // When true (the desktop rail), labels are hidden until the rail is
  // hovered/focused — they fade in via the `group/sidebar` on the
  // <aside>. When false (the mobile drawer), labels are always shown.
  collapsible?: boolean;
}) {
  const pathname = usePathname();

  // Label visibility: gated on the rail's hover/focus when collapsible,
  // always visible in the drawer.
  const labelClass = collapsible
    ? "whitespace-nowrap opacity-0 transition-opacity duration-200 group-hover/sidebar:opacity-100 group-focus-within/sidebar:opacity-100"
    : "whitespace-nowrap";

  // Glass treatment for the active item: a translucent sonar tint +
  // backdrop-blur + a 3px left bar. The base carries a transparent left
  // border of the same width so switching active state doesn't shift
  // the label. (Over the solid sidebar surface the blur is mostly
  // imperceptible — the tint + bar carry the effect; the blur is there
  // for surfaces that do have something behind, e.g. the mobile drawer
  // over the dimmed backdrop.)
  // All-longhand border props (never the `borderLeft` shorthand): React
  // warns and mis-diffs when a shorthand and its longhand override mix
  // across rerenders, which left the sonar bar stuck on the previously
  // active item. Same keys in both objects → clean toggle.
  const baseStyle: React.CSSProperties = {
    borderLeftWidth: "3px",
    borderLeftStyle: "solid",
    borderLeftColor: "transparent",
    transition: "all 200ms var(--ease-out-water)",
  };
  // Glassmorphism: a diagonal sonar sheen, a bright top edge (the glass
  // catching light), and a soft sonar-tinted drop shadow for depth.
  // True frosted backdrop-blur needs texture BEHIND the element; the
  // sidebar is a solid surface, so the glass read comes from the sheen
  // + highlight + shadow rather than the blur (kept for the mobile
  // drawer, which sits over the dimmed backdrop).
  const activeStyle: React.CSSProperties = {
    ...baseStyle,
    backgroundImage:
      "linear-gradient(135deg, color-mix(in srgb, var(--sonar-500) 24%, transparent), color-mix(in srgb, var(--sonar-500) 7%, transparent))",
    backdropFilter: "blur(10px)",
    WebkitBackdropFilter: "blur(10px)",
    boxShadow:
      "inset 0 1px 0 color-mix(in srgb, #ffffff 35%, transparent), 0 2px 10px color-mix(in srgb, var(--sonar-500) 20%, transparent)",
    borderLeftColor: "var(--sonar-500)",
  };

  const items: NavItem[] = [
    { href: homeHref, label: "Home", icon: <IconHome />, exact: true },
    // Order mirrors the survey-setup fill sequence: Colaboradores →
    // Categorias de Avaliadores → Seções → Perguntas → Configs (you
    // define sections before the questions that live in them). Only the
    // screens that exist are listed; future items slot into place.
    { href: "/admin/colaboradores", label: "Colaboradores", icon: <IconUsers /> },
    {
      href: "/admin/evaluator-role-categories",
      label: "Categorias de Avaliadores",
      icon: <IconLayers />,
    },
    { href: "/admin/escalas", label: "Escalas", icon: <IconScale /> },
    { href: "/admin/sections", label: "Seções", icon: <IconList /> },
    { href: "/admin/questions", label: "Perguntas", icon: <IconListChecks /> },
    { href: "/admin/modelos", label: "Modelos", icon: <IconClipboard /> },
    { href: "/admin/ciclos", label: "Ciclos", icon: <IconCycle /> },
  ];

  return (
    <nav aria-label="Navegação do admin" className="flex flex-col gap-0.5 p-3">
      {items.map((item) => {
        const active = isActive(pathname, item.href, item.exact);
        return (
          <Link
            key={item.label}
            href={item.href}
            onClick={(e) => {
              // Blur the link after a mouse click so the rail can
              // collapse on mouse-out. Without this, `:focus-within`
              // on the sidebar keeps the labels expanded after every
              // navigation, even when the cursor has moved away.
              // Keyboard users still get the rail expanded via
              // `:focus-within` while tabbing — they re-enter via
              // keyboard on the next page.
              e.currentTarget.blur();
              onNavigate?.();
            }}
            aria-current={active ? "page" : undefined}
            title={collapsible ? item.label : undefined}
            className={
              active
                ? "flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-sm font-medium text-sonar-700"
                : "flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-sm text-text-secondary hover:bg-neutral-100 hover:text-text-primary"
            }
            style={active ? activeStyle : baseStyle}
          >
            <span className="flex shrink-0 items-center">{item.icon}</span>
            <span className={labelClass}>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
