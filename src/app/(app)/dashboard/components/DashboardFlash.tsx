"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Flash banner for /dashboard and for the admin home (/admin), where the
 * proxy takes an admin who just sent an evaluation. Same UX contract as
 * CycleFlash: 4s auto-dismiss + URL cleanup via
 * window.history.replaceState (not router.replace, which would re-render
 * the tree). Surfaces the post-submit toast after the response screen
 * redirects here.
 */
const FLASH: Record<string, { type: "success" | "info"; message: string }> = {
  "flash=avaliacao-enviada": {
    type: "success",
    message: "Avaliação enviada com sucesso. Obrigado.",
  },
  "flash=ja-enviada": {
    type: "info",
    message: "Esta avaliação já havia sido enviada.",
  },
};

const FLASH_KEYS = ["flash"] as const;

export function DashboardFlash() {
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
    flash.type === "success" ? "var(--color-success)" : "var(--color-info)";

  return (
    <div
      role="alert"
      className="mb-6 rounded-md border px-4 py-3 text-sm"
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
