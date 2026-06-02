"use client";

import { useState } from "react";

import { Likert } from "@/components/ui/Likert";

/**
 * TEMPORARY preview page for the Likert component (Sprint 3 F3) so we can
 * eyeball the hover/selected states before wiring it into /avaliar (F4).
 * Authenticated (proxy-gated, not in the allowlist). Remove — or evolve
 * into a proper component lab — once the component is validated.
 */
const MOCK_QUESTIONS = [
  "Comunica-se com clareza com o time.",
  "Entrega no prazo combinado.",
  "Dá e recebe feedback de forma construtiva.",
];

export default function LikertLabPage() {
  const [answers, setAnswers] = useState<Record<number, number>>({});

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-bold text-text-primary">Likert — preview</h1>
      <p className="mt-2 text-sm text-text-secondary">
        Página temporária pra avaliar o componente. Hover = contorno da
        borda; selecionado = preenchido com a cor ponderada.
      </p>

      <div className="mt-8 flex flex-col gap-8">
        {MOCK_QUESTIONS.map((question, i) => (
          <div key={i} className="flex flex-col gap-3">
            <p className="text-base font-medium text-text-primary">
              {i + 1}. {question}
            </p>
            <Likert
              value={answers[i] ?? null}
              onChange={(v) => setAnswers((prev) => ({ ...prev, [i]: v }))}
              ariaLabel={question}
            />
            <p className="text-xs text-text-tertiary">
              Selecionado: {answers[i] ? `${answers[i]}/5` : "—"}
            </p>
          </div>
        ))}

        <div className="flex flex-col gap-3">
          <p className="text-base font-medium text-text-primary">
            Estado desabilitado
          </p>
          <Likert
            value={3}
            onChange={() => {}}
            disabled
            ariaLabel="Exemplo desabilitado"
          />
        </div>
      </div>
    </div>
  );
}
