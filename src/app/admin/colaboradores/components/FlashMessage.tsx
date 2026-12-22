"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Reads the flash querystring set by the server actions and shows a
 * banner. Closed list — anything not mapped renders nothing (the
 * querystring is attacker-controllable; only known flags display).
 *
 * No local state: visibility is derived purely from the URL. After
 * 4s an effect `router.replace`s the URL with the flash params
 * stripped (empresa preserved) — that re-render removes the banner.
 * Keeping state out of the effect avoids setState-in-effect and
 * makes "the URL is the single source of truth" literally true.
 *
 * success → color-mix over --color-success; error → over
 * --color-danger. Same banner recipe as the login error (14% bg /
 * 30% border / full token text), so it tracks the theme.
 */
const FLASH: Record<string, { type: "success" | "error"; message: string }> =
  {
    "created=true": {
      type: "success",
      message: "Colaborador cadastrado com sucesso. Onboarding pendente.",
    },
    "updated=true": {
      type: "success",
      message: "Colaborador atualizado com sucesso.",
    },
    "toggled=true": {
      type: "success",
      message: "Status do colaborador atualizado.",
    },
    "resent=true": {
      type: "success",
      message: "E-mail de onboarding reenviado com sucesso.",
    },
    "promoted=true": {
      type: "success",
      message:
        "A pessoa agora é administradora da empresa. Ela precisa entrar de novo no Sonar para ver a área administrativa.",
    },
    "error=not_promotable": {
      type: "error",
      message:
        "Só um colaborador ativo pode se tornar administrador. Atualize a página e confira o cadastro.",
    },
    "error=max_users": {
      type: "error",
      message:
        "Empresa atingiu o limite de colaboradores ativos contratados. Desative colaboradores antes de ativar este.",
    },
    "error=not_found": {
      type: "error",
      message: "Colaborador não encontrado ou sem permissão.",
    },
    "error=pending_onboarding": {
      type: "error",
      message:
        "Colaborador ainda não completou o onboarding. Use 'Reenviar onboarding' quando disponível.",
    },
    "error=unknown": {
      type: "error",
      message:
        "Erro ao atualizar status. Tente novamente em alguns instantes.",
    },
    "error=email_failed": {
      type: "error",
      message:
        "Não foi possível enviar o e-mail no momento. Tente novamente em alguns instantes.",
    },
    "error=already_onboarded": {
      type: "error",
      message:
        "Colaborador já completou o onboarding. Não é possível reenviar.",
    },
    "error=user_inactive": {
      type: "error",
      message:
        "Colaborador está desativado. Reative antes de reenviar o onboarding.",
    },
  };

const FLASH_KEYS = [
  "created",
  "updated",
  "toggled",
  "resent",
  "promoted",
  "error",
] as const;

export function FlashMessage() {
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
