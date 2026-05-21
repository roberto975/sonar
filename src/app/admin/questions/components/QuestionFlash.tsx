"use client";

import { useEffect, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Flash banner for the perguntas screen — same recipe as the other
 * admin screens (closed map, URL stripped after 4s). create/edit set
 * their flag via the client after the modal closes; toggle + reorder
 * set theirs via redirect. The flag strip preserves ?empresa= +
 * ?sections= so the filtered view survives.
 */
const FLASH: Record<string, { type: "success" | "error"; message: string }> = {
  "created=true": { type: "success", message: "Pergunta criada com sucesso." },
  "updated=true": {
    type: "success",
    message: "Pergunta atualizada com sucesso.",
  },
  "deactivated=true": { type: "success", message: "Pergunta desativada." },
  "reactivated=true": { type: "success", message: "Pergunta reativada." },
  "reordered=true": { type: "success", message: "Ordem atualizada." },
  "error=true": {
    type: "error",
    message: "Pergunta não encontrada ou sem permissão.",
  },
  "error_unknown=true": {
    type: "error",
    message: "Erro ao atualizar a pergunta. Tente novamente em alguns instantes.",
  },
};

const FLASH_KEYS = [
  "created",
  "updated",
  "deactivated",
  "reactivated",
  "reordered",
  "error",
  "error_unknown",
] as const;

export function QuestionFlash() {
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
