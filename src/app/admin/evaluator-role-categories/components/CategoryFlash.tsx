"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Flash banner for the categorias screen — same recipe as the
 * colaboradores FlashMessage (closed map of known flags, no local
 * state, URL stripped after 4s, color-mix banner over success/danger
 * tokens). Create/edit set their flag via the client (router.replace
 * after the modal closes); the toggle action sets its flag via
 * redirect.
 */
const FLASH: Record<string, { type: "success" | "error"; message: string }> = {
  "created=true": {
    type: "success",
    message: "Categoria criada com sucesso.",
  },
  "updated=true": {
    type: "success",
    message: "Categoria atualizada com sucesso.",
  },
  "deactivated=true": {
    type: "success",
    message: "Categoria desativada.",
  },
  "reactivated=true": {
    type: "success",
    message: "Categoria reativada.",
  },
  "error=system": {
    type: "error",
    message: "Categorias padrão não podem ser desativadas.",
  },
  "error=not_found": {
    type: "error",
    message: "Categoria não encontrada ou sem permissão.",
  },
  "error=unknown": {
    type: "error",
    message: "Erro ao atualizar a categoria. Tente novamente em alguns instantes.",
  },
};

const FLASH_KEYS = [
  "created",
  "updated",
  "deactivated",
  "reactivated",
  "error",
] as const;

export function CategoryFlash() {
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
