"use client";

import { useState, useTransition } from "react";

import { updateQuestion } from "../actions";
import type { ActiveSection } from "../queries";
import {
  INTERPRETATION_MAX,
  InterpretationField,
} from "./InterpretationField";

const INPUT_CLASS =
  "w-full rounded-md border border-border-strong bg-surface-card text-base text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)] disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-text-tertiary";

const INPUT_STYLE: React.CSSProperties = {
  paddingTop: "var(--input-py)",
  paddingBottom: "var(--input-py)",
  paddingLeft: "var(--input-px)",
  paddingRight: "var(--input-px)",
  transition:
    "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
};

const MAX = 400;

/**
 * Edit form, rendered inside the shared <Modal>. Section select lists
 * active sections PLUS the question's current section even if inactive
 * (marked "(desativada)", pre-selected) — D13. So the question can be
 * edited in place or moved to an active section, but not into a
 * different inactive one. Moving to another section re-homes it at the
 * end of that section (the action handles display_order).
 */
export function EditQuestionForm({
  id,
  defaultText,
  defaultDescription,
  defaultSupportsComment,
  currentSection,
  activeSections,
  onCancel,
  onSuccess,
}: {
  id: string;
  defaultText: string;
  defaultDescription: string | null;
  defaultSupportsComment: boolean;
  currentSection: { id: string; name: string; isActive: boolean };
  activeSections: ActiveSection[];
  onCancel: () => void;
  onSuccess: (sectionId: string) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [text, setText] = useState(defaultText);
  const [description, setDescription] = useState(defaultDescription ?? "");

  const over =
    text.length > MAX || description.length > INTERPRETATION_MAX;

  const sectionOptions = currentSection.isActive
    ? activeSections
    : [
        { id: currentSection.id, name: `${currentSection.name} (desativada)` },
        ...activeSections,
      ];

  function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    const submittedSectionId = String(formData.get("sectionId") ?? "");
    startTransition(async () => {
      const result = await updateQuestion(formData);
      if (result.ok) {
        onSuccess(submittedSectionId);
      } else {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
      }
    });
  }

  return (
    <form action={handleSubmit} className="flex flex-col gap-5">
      <input type="hidden" name="id" value={id} />

      {error && (
        <div
          role="alert"
          className="rounded-md border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-danger) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-danger) 30%, transparent)",
            color: "var(--color-danger)",
          }}
        >
          {error}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="text"
          className="text-sm font-medium text-text-primary"
        >
          Texto da pergunta
        </label>
        <textarea
          id="text"
          name="text"
          rows={4}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        />
        <span
          className="self-end text-xs"
          style={{
            color:
              text.length > MAX ? "var(--color-danger)" : "var(--text-tertiary)",
          }}
        >
          {text.length} / {MAX}
        </span>
        {fieldErrors.text && (
          <span className="text-xs" style={{ color: "var(--color-danger)" }}>
            {fieldErrors.text}
          </span>
        )}
      </div>

      <InterpretationField
        value={description}
        onChange={setDescription}
        disabled={isPending}
        error={fieldErrors.description}
        inputClassName={INPUT_CLASS}
        inputStyle={INPUT_STYLE}
      />

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="sectionId"
          className="text-sm font-medium text-text-primary"
        >
          Seção
        </label>
        <select
          id="sectionId"
          name="sectionId"
          defaultValue={currentSection.id}
          disabled={isPending}
          className={INPUT_CLASS}
          style={INPUT_STYLE}
        >
          {sectionOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <span className="text-xs text-text-tertiary">
          Mover para outra seção adiciona a pergunta ao fim dela. Use as setas
          para reordenar.
        </span>
        {fieldErrors.sectionId && (
          <span className="text-xs" style={{ color: "var(--color-danger)" }}>
            {fieldErrors.sectionId}
          </span>
        )}
      </div>

      <label className="flex cursor-pointer items-start gap-2 text-sm text-text-secondary">
        <input
          type="checkbox"
          name="supportsComment"
          defaultChecked={defaultSupportsComment}
          disabled={isPending}
          className="mt-0.5 accent-sonar-500"
        />
        <span>
          Permite que o respondente adicione um comentário ao responder esta
          pergunta.
        </span>
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending || over}
          className="inline-flex items-center justify-center rounded-md bg-sonar-500 px-5 font-medium text-text-on-accent hover:bg-sonar-700 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            height: "var(--btn-lg-height)",
            transition:
              "background-color var(--duration-fast) var(--ease-out-water)",
          }}
        >
          {isPending ? "Salvando…" : "Salvar Alterações"}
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
