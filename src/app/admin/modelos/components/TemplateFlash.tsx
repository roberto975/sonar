"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Flash banner for the modelos screen. After 4s it auto-dismisses
 * locally and rewrites the URL via window.history.replaceState — NOT
 * router.replace — to avoid the Next re-render that would yank focus
 * out of any input the admin is currently typing in.
 */
const FLASH: Record<string, { type: "success" | "error"; message: string }> = {
  "created=true": { type: "success", message: "Modelo criado com sucesso." },
  "updated=true": {
    type: "success",
    message: "Modelo atualizado com sucesso.",
  },
  "deactivated=true": { type: "success", message: "Modelo desativado." },
  "reactivated=true": { type: "success", message: "Modelo reativado." },
  "error=not_found": {
    type: "error",
    message: "Modelo não encontrado ou sem permissão.",
  },
  "error=unknown": {
    type: "error",
    message: "Erro ao atualizar o modelo. Tente novamente em alguns instantes.",
  },
};

const FLASH_KEYS = [
  "created",
  "updated",
  "deactivated",
  "reactivated",
  "error",
] as const;

export function TemplateFlash() {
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
