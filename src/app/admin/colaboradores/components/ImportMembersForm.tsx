"use client";

import { useState, useTransition } from "react";

import { importMembersFromExcel } from "../actions";
import type { ImportRowError } from "../queries";

/**
 * Bulk-import modal body (rendered inside the shared <Modal>). Mirrors
 * CreateMemberForm's client-action pattern: submit → read the
 * ImportMembersResult → either show per-row errors inline (modal stays
 * open to retry) or a success summary with a "Concluir" button that
 * bubbles up so the parent closes + refreshes the list.
 *
 * The import is all-or-nothing server-side, so a failure means nothing
 * was written — the admin fixes the sheet and re-imports.
 */

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface-card text-sm text-text-primary file:mr-3 file:rounded-md file:border-0 file:bg-surface-shallow file:px-3 file:py-1.5 file:text-sm file:text-text-secondary";

const DANGER_BOX_STYLE: React.CSSProperties = {
  background: "color-mix(in oklab, var(--color-danger) 14%, transparent)",
  borderColor: "color-mix(in oklab, var(--color-danger) 30%, transparent)",
  color: "var(--color-danger)",
};

export function ImportMembersForm({
  companyId,
  companyName,
  onCancel,
  onSuccess,
}: {
  companyId: string;
  companyName: string | null;
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<ImportRowError[]>([]);
  const [hasFile, setHasFile] = useState(false);
  const [done, setDone] = useState<{
    imported: number;
    updated: number;
    emailsSent: number;
    emailsFailed: number;
  } | null>(null);

  function handleSubmit(formData: FormData) {
    setError(null);
    setRowErrors([]);
    startTransition(async () => {
      const result = await importMembersFromExcel(formData);
      if (result.ok) {
        setDone({
          imported: result.imported,
          updated: result.updated,
          emailsSent: result.emailsSent,
          emailsFailed: result.emailsFailed,
        });
      } else {
        setError(result.error);
        setRowErrors(result.rowErrors ?? []);
      }
    });
  }

  if (done) {
    return (
      <div className="flex flex-col gap-5">
        <div
          role="status"
          className="rounded-md border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-primary"
        >
          <p className="font-medium">
            Importação concluída: {done.imported} colaborador(es)
            cadastrado(s) e {done.updated} atualizado(s).
          </p>
          {done.emailsSent > 0 && (
            <p className="mt-1 text-text-secondary">
              {done.emailsSent} e-mail(s) de onboarding enviado(s).
            </p>
          )}
          {done.emailsFailed > 0 && (
            <p className="mt-1 text-text-secondary">
              {done.emailsFailed} e-mail(s) não puderam ser enviados — use
              “Reenviar” na lista para tentar de novo.
            </p>
          )}
        </div>
        <div>
          <button
            type="button"
            onClick={onSuccess}
            className="inline-flex items-center justify-center rounded-md bg-sonar-500 px-5 font-medium text-text-on-accent hover:bg-sonar-700"
            style={{
              height: "var(--btn-lg-height)",
              transition:
                "background-color var(--duration-fast) var(--ease-out-water)",
            }}
          >
            Concluir
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={handleSubmit} className="flex flex-col gap-5">
      <input type="hidden" name="companyId" value={companyId} />

      {companyName && (
        <p className="text-sm text-text-secondary">
          Empresa: <strong className="text-text-primary">{companyName}</strong>
        </p>
      )}

      <p className="text-sm text-text-secondary">
        Baixe o modelo, preencha uma linha por colaborador (Nome e E-mail;
        Cargo e E-mail do líder direto são opcionais) e envie aqui. Quem já
        está cadastrado tem nome, cargo e líder atualizados; cargo ou líder em
        branco mantêm o valor atual.{" "}
        <a
          href="/api/colaboradores/template"
          download
          className="font-medium text-sonar-700 underline underline-offset-2"
        >
          Baixar modelo .xlsx
        </a>
      </p>

      {error && (
        <div
          role="alert"
          className="rounded-md border px-4 py-3 text-sm"
          style={DANGER_BOX_STYLE}
        >
          {error}
        </div>
      )}

      {rowErrors.length > 0 && (
        <ul className="max-h-48 overflow-auto rounded-md border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
          {rowErrors.map((rowError, i) => (
            <li key={`${rowError.row}-${i}`} className="py-0.5">
              <strong className="text-text-primary">Linha {rowError.row}:</strong>{" "}
              {rowError.message}
            </li>
          ))}
        </ul>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-text-primary">
          Arquivo .xlsx preenchido
        </span>
        <input
          type="file"
          name="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          disabled={isPending}
          onChange={(e) => setHasFile((e.target.files?.length ?? 0) > 0)}
          className={INPUT_CLASS}
          style={{ padding: "var(--input-py) var(--input-px)" }}
        />
      </label>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="sendOnboarding"
          defaultChecked
          disabled={isPending}
          className="mt-0.5 accent-sonar-500"
        />
        <span>
          <span className="block font-medium text-text-primary">
            Enviar e-mail de onboarding
          </span>
          <span className="text-text-secondary">
            Cada colaborador importado recebe o link para definir a senha.
            Desmarque para cadastrar sem enviar agora.
          </span>
        </span>
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending || !hasFile}
          className="inline-flex items-center justify-center rounded-md bg-sonar-500 px-5 font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            height: "var(--btn-lg-height)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending ? "Importando…" : "Importar"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="text-sm text-text-secondary underline-offset-2 hover:underline disabled:opacity-50"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
