"use client";

import { useEffect, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const flash = useMemo(() => {
    for (const key of FLASH_KEYS) {
      const value = searchParams.get(key);
      if (value) {
        const hit = FLASH[`${key}=${value}`];
        if (hit) return hit;
      }
    }
    return null;
  }, [searchParams]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => {
      const params = new URLSearchParams(searchParams);
      for (const key of FLASH_KEYS) params.delete(key);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    }, 4000);
    return () => clearTimeout(t);
  }, [flash, pathname, router, searchParams]);

  if (!flash) return null;

  const token =
    flash.type === "success" ? "var(--color-success)" : "var(--color-danger)";

  return (
    <div
      role="alert"
      className="rounded-md border px-4 py-3"
      style={{
        background: `color-mix(in oklab, ${token} 14%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 30%, transparent)`,
        color: token,
        fontSize: "var(--text-sm)",
      }}
    >
      {flash.message}
    </div>
  );
}
