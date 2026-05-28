"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Flash banner for the seções screen — same recipe as the colaboradores
 * FlashMessage / categorias CategoryFlash (closed map, no local state,
 * URL stripped after 4s). create/edit set their flag via the client
 * after the modal closes; toggle + reorder set theirs via redirect.
 */
const FLASH: Record<string, { type: "success" | "error"; message: string }> = {
  "created=true": { type: "success", message: "Seção criada com sucesso." },
  "updated=true": { type: "success", message: "Seção atualizada com sucesso." },
  "deactivated=true": { type: "success", message: "Seção desativada." },
  "reactivated=true": { type: "success", message: "Seção reativada." },
  "reordered=true": { type: "success", message: "Ordem atualizada." },
  "error=not_found": {
    type: "error",
    message: "Seção não encontrada ou sem permissão.",
  },
  "error=unknown": {
    type: "error",
    message: "Erro ao atualizar a seção. Tente novamente em alguns instantes.",
  },
};

const FLASH_KEYS = [
  "created",
  "updated",
  "deactivated",
  "reactivated",
  "reordered",
  "error",
] as const;

export function SectionFlash() {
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
