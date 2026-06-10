"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { signOutAction } from "@/lib/auth/actions";

/**
 * User menu: a button showing the signed-in identity (name, since
 * M0019), with a dropdown that shows the email as a subtitle, a
 * "Configurações" link (password + theme, PRODUCT.md §2.2) and a
 * "Sair" item.
 *
 * `displayName` is the user's name (the call site falls back to the
 * email when name is empty); `email` is always the email, shown as the
 * dropdown subtitle so the identity is unambiguous even when the
 * trigger shows a name.
 *
 * "Sair" is a `<form action={signOutAction}>` — a server action, so
 * logout works without JS and without `next-auth/react`. Everything
 * else here is local UI state (open/close), which is why this is a
 * client component.
 *
 * Accessibility: the trigger exposes `aria-haspopup="menu"` /
 * `aria-expanded`; the panel is `role="menu"` with a `menuitem`.
 * The menu closes on outside click and on Escape, and Escape
 * returns focus to the trigger so keyboard users are not stranded.
 */
export function UserMenu({
  displayName,
  email,
}: {
  displayName: string;
  email: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-[var(--radius-md)] border border-border-default bg-surface-card px-3 py-2 text-sm text-text-secondary transition-colors duration-150 hover:text-text-primary"
      >
        <span className="max-w-[180px] truncate">{displayName}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Menu do usuário"
          className="absolute right-0 z-50 mt-2 min-w-[220px] max-w-[280px] overflow-hidden rounded-[var(--radius-md)] border border-border-default bg-surface-card shadow-[var(--shadow-md)]"
        >
          {email && (
            <div
              className="truncate border-b border-border-subtle px-4 py-2.5 text-xs text-text-tertiary"
              title={email}
            >
              {email}
            </div>
          )}
          <Link
            href="/configuracoes"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="block w-full px-4 py-2.5 text-left text-sm text-text-secondary transition-colors duration-150 hover:bg-neutral-100 hover:text-text-primary"
          >
            Configurações
          </Link>
          <form action={signOutAction}>
            <button
              type="submit"
              role="menuitem"
              className="w-full px-4 py-2.5 text-left text-sm text-text-secondary transition-colors duration-150 hover:bg-neutral-100 hover:text-text-primary"
            >
              Sair
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
