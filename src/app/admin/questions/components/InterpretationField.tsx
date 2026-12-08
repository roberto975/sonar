"use client";

/**
 * "Como interpretar esta pergunta" (M0039, board item 2), shared by the
 * create and edit forms. Optional, up to 1000 characters (DB CHECK
 * questions_description_length; the schema trims and turns empty into
 * null). The respondent sees it collapsed below the question, and the
 * report shows it. It is frozen when a cycle starts, like the question
 * text, so the hint says when an edit takes effect.
 */

export const INTERPRETATION_MAX = 1000;

export function InterpretationField({
  value,
  onChange,
  disabled,
  error,
  inputClassName,
  inputStyle,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  error?: string;
  inputClassName: string;
  inputStyle: React.CSSProperties;
}) {
  const over = value.length > INTERPRETATION_MAX;
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor="description"
        className="text-sm font-medium text-text-primary"
      >
        Como interpretar esta pergunta{" "}
        <span className="font-normal text-text-tertiary">(opcional)</span>
      </label>
      <textarea
        id="description"
        name="description"
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={inputClassName}
        style={inputStyle}
      />
      <span className="text-xs text-text-tertiary">
        Aparece recolhido abaixo da pergunta, na tela de avaliação e no
        relatório. Vale para os ciclos iniciados depois de salvar.
      </span>
      <span
        className="self-end text-xs"
        style={{
          color: over ? "var(--color-danger)" : "var(--text-tertiary)",
        }}
      >
        {value.length} / {INTERPRETATION_MAX}
      </span>
      {error && (
        <span className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      )}
    </div>
  );
}
