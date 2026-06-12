"use client";

import { useState } from "react";

import { Likert } from "@/components/ui/Likert";

/**
 * Interactive Likert sample for the landing "Relatórios" section —
 * the REAL response control (src/components/ui/Likert.tsx) holding
 * throwaway local state, so a visitor can click around and feel the
 * exact thing an evaluator uses. Nothing is recorded anywhere.
 *
 * Custom labels (a per-cycle feature anyway): the default agreement
 * scale's "totalmente" is wider than a cell at this card's width and
 * overflowed the button (smoke 2026-06-12), so the demo uses an
 * equally real wording whose longest word fits.
 */
const DEMO_LABELS = [
  "Discordo muito",
  "Discordo",
  "Neutro",
  "Concordo",
  "Concordo muito",
] as const;

export function LikertDemo() {
  const [value, setValue] = useState<number | null>(4);
  return (
    <Likert
      value={value}
      onChange={setValue}
      labels={DEMO_LABELS}
      ariaLabel="Exemplo interativo da escala de resposta"
    />
  );
}
