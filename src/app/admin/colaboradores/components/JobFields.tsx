"use client";

/**
 * Job title and direct leader fields (M0040, board items 3 and 7), shared
 * by the create and edit forms. Both optional. The title is frozen into
 * each cycle at activation (cycle_evaluatees), so editing it never changes
 * a cycle already running. The leader list is the company's active people
 * (the edit form leaves the person themself out); the action re-checks
 * the choice and the database enforces it.
 */

export interface LeaderOption {
  id: string;
  name: string;
}

export function JobFields({
  defaultJobTitle,
  defaultLeaderId,
  leaderOptions,
  disabled,
  fieldErrors,
  inputClassName,
  inputStyle,
}: {
  defaultJobTitle: string;
  defaultLeaderId: string;
  leaderOptions: LeaderOption[];
  disabled: boolean;
  fieldErrors: Record<string, string>;
  inputClassName: string;
  inputStyle: React.CSSProperties;
}) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="jobTitle" className="text-sm font-medium text-text-primary">
          Cargo <span className="font-normal text-text-tertiary">(opcional)</span>
        </label>
        <input
          id="jobTitle"
          name="jobTitle"
          type="text"
          maxLength={100}
          defaultValue={defaultJobTitle}
          disabled={disabled}
          className={inputClassName}
          style={inputStyle}
        />
        <span className="text-xs text-text-tertiary">
          Aparece no cabeçalho da avaliação e no relatório. Cada ciclo guarda o
          cargo da data em que começou.
        </span>
        <FieldError message={fieldErrors.jobTitle} />
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="directLeaderId"
          className="text-sm font-medium text-text-primary"
        >
          Líder direto{" "}
          <span className="font-normal text-text-tertiary">(opcional)</span>
        </label>
        <select
          id="directLeaderId"
          name="directLeaderId"
          defaultValue={defaultLeaderId}
          disabled={disabled}
          className={inputClassName}
          style={inputStyle}
        >
          <option value="">Sem líder direto</option>
          {leaderOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        <FieldError message={fieldErrors.directLeaderId} />
      </div>
    </>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span className="text-xs" style={{ color: "var(--color-danger)" }}>
      {message}
    </span>
  );
}
