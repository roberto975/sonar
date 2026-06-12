"use client";

import { useState } from "react";

import { Likert } from "@/components/ui/Likert";

/**
 * Interactive Likert sample for the landing "Relatórios" section —
 * the REAL response control (src/components/ui/Likert.tsx) holding
 * throwaway local state, so a visitor can click around and feel the
 * exact thing an evaluator uses. Nothing is recorded anywhere.
 */
export function LikertDemo() {
  const [value, setValue] = useState<number | null>(4);
  return (
    <Likert
      value={value}
      onChange={setValue}
      ariaLabel="Exemplo interativo da escala de resposta"
    />
  );
}
