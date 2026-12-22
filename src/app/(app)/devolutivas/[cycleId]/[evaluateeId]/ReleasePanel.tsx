"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { releaseReportAction } from "./actions";

/**
 * The feedback owner's early release (M0047, docs/ANONYMITY.md §3.15): the
 * explanation and the button before, "liberado em DD/MM" after.
 *
 * One component for both states, kept mounted across the server re-render
 * that follows a release (router.refresh), so a message set by the click
 * survives it: when the e-mail did not go out, the owner still reads that
 * they have to warn the person themself.
 *
 * Not undoable, so it confirms first, and the confirmation says what the
 * person receives. The page renders this only when a release is possible or
 * already happened (earlyReleaseBlock); the action checks again and the
 * database policy has the last word. Dates arrive formatted (BRT) from the
 * server.
 */
export function ReleasePanel({
  cycleId,
  evaluateeId,
  evaluateeFirstName,
  hasReport,
  releaseDate,
  releasedOn,
}: {
  cycleId: string;
  evaluateeId: string;
  evaluateeFirstName: string;
  /** False when there was no quorum: what is released is the notice. */
  hasReport: boolean;
  /** The cycle's release date, DD/MM/AAAA. */
  releaseDate: string;
  /** When the owner released, DD/MM/AAAA; null while not released. */
  releasedOn: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{
    tone: "danger" | "warning";
    text: string;
  } | null>(null);
  const name = evaluateeFirstName;
  const copy = hasReport ? REPORT_COPY : NOTICE_COPY;

  function onClick() {
    if (!window.confirm(copy.confirm(name))) return;
    setMessage(null);
    const formData = new FormData();
    formData.set("cycleId", cycleId);
    formData.set("evaluateeId", evaluateeId);
    startTransition(async () => {
      const result = await releaseReportAction(formData);
      if (!result.ok) {
        setMessage({ tone: "danger", text: result.error });
        return;
      }
      if (!result.emailSent) {
        setMessage({
          tone: "warning",
          text: `O e-mail para ${name} não foi enviado. Avise a pessoa de que já pode entrar no Sonar.`,
        });
      }
      router.refresh();
    });
  }

  const token = releasedOn ? "var(--color-success)" : "var(--sonar-500)";
  return (
    <section
      className="flex flex-col gap-2 rounded-[var(--radius-md)] border px-4 py-3"
      style={{
        background: `color-mix(in oklab, ${token} 8%, transparent)`,
        borderColor: `color-mix(in oklab, ${token} 28%, transparent)`,
      }}
    >
      <h2 className="text-sm font-semibold text-text-primary">
        {releasedOn ? copy.doneTitle(releasedOn) : copy.title}
      </h2>
      <p className="text-sm text-text-secondary">
        {releasedOn ? copy.done(name) : copy.body(name, releaseDate)}
      </p>
      {!releasedOn && (
        <div>
          <button
            type="button"
            onClick={onClick}
            disabled={pending}
            className="rounded-[var(--radius-md)] bg-sonar-500 px-3 py-1.5 text-sm font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Liberando…" : `${copy.button} para ${name}`}
          </button>
        </div>
      )}
      {message && (
        <p
          role="alert"
          className="text-sm"
          style={{ color: `var(--color-${message.tone})` }}
        >
          {message.text}
        </p>
      )}
    </section>
  );
}

interface ReleaseCopy {
  title: string;
  button: string;
  body: (name: string, releaseDate: string) => string;
  confirm: (name: string) => string;
  doneTitle: (releasedOn: string) => string;
  done: (name: string) => string;
}

const IRREVERSIBLE = "A liberação não pode ser desfeita.";

const REPORT_COPY: ReleaseCopy = {
  title: "Liberar o relatório antes da data",
  button: "Liberar relatório",
  body: (name, releaseDate) =>
    `${name} lê o próprio relatório em ${releaseDate}. Depois da conversa de devolutiva, você pode liberá-lo antes: ${name} recebe um e-mail e passa a ler na hora. ${IRREVERSIBLE}`,
  confirm: (name) =>
    `Liberar o relatório para ${name} agora?\n\n${name} recebe um e-mail e passa a ler o próprio relatório. ${IRREVERSIBLE}`,
  doneTitle: (releasedOn) => `Relatório liberado em ${releasedOn}`,
  done: (name) => `Você liberou este relatório. ${name} já pode lê-lo no Sonar.`,
};

const NOTICE_COPY: ReleaseCopy = {
  title: "Liberar o aviso antes da data",
  button: "Liberar aviso",
  body: (name, releaseDate) =>
    `Não há relatório para liberar, mas ${name} só fica sabendo disso em ${releaseDate}. Depois de conversar, você pode liberar o aviso antes: ${name} recebe um e-mail dizendo que não houve respondentes suficientes. ${IRREVERSIBLE}`,
  confirm: (name) =>
    `Liberar o aviso para ${name} agora?\n\n${name} recebe um e-mail dizendo que não houve respondentes suficientes para gerar o relatório. ${IRREVERSIBLE}`,
  doneTitle: (releasedOn) => `Aviso liberado em ${releasedOn}`,
  done: (name) =>
    `Você liberou o aviso. ${name} já sabe que este ciclo não gerou relatório.`,
};
