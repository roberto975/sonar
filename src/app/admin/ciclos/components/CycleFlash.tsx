"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Flash banner for /admin/ciclos. Same UX contract as the other
 * admin flashes: 4s auto-dismiss + URL cleanup via
 * window.history.replaceState (NOT router.replace) so the dismissal
 * doesn't re-render the page tree and yank focus out of an input.
 */
const FLASH: Record<string, { type: "success" | "error"; message: string }> = {
  "flash=activated": {
    type: "success",
    message: "Ciclo iniciado com sucesso.",
  },
  "flash=deleted": { type: "success", message: "Rascunho excluído." },
  "error=not_draft": {
    type: "error",
    message: "Este ciclo não é mais um rascunho.",
  },
  "error=not_found": {
    type: "error",
    message: "Rascunho não encontrado ou sem permissão.",
  },
  "error=unknown": {
    type: "error",
    message: "Erro inesperado. Tente novamente em alguns instantes.",
  },
};

const FLASH_KEYS = ["flash", "error"] as const;

export function CycleFlash() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  let activeKey: string | null = null;
  for (const key of FLASH_KEYS) {
    const value = searchParams.get(key);
    if (value && FLASH[`${key}=${value}`]) {
      activeKey = `${key}=${value}`;
      break;
    }
  }

  useEffect(() => {
    if (!activeKey) return;
    const keySnapshot = activeKey;
    const t = setTimeout(() => {
      setDismissedKey(keySnapshot);
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        let touched = false;
        for (const key of FLASH_KEYS) {
          if (params.has(key)) {
            params.delete(key);
            touched = true;
          }
        }
        if (touched) {
          const qs = params.toString();
          window.history.replaceState(
            null,
            "",
            qs ? `${pathname}?${qs}` : pathname,
          );
        }
      }
    }, 4000);
    return () => clearTimeout(t);
  }, [activeKey, pathname]);

  if (!activeKey || dismissedKey === activeKey) return null;
  const flash = FLASH[activeKey]!;

  const token =
    flash.type === "success" ? "var(--color-success)" : "var(--color-danger)";

  return (
    <div
      role="alert"
      className="rounded-md border px-4 py-3 text-sm"
      style={{
        background: `color-mix(in oklab, ${token} 14%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 30%, transparent)`,
        color: token,
      }}
    >
      {flash.message}
    </div>
  );
}
