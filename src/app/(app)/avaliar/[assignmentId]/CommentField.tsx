import {
  describeCommentIssue,
  MAX_COMMENT_LENGTH,
  type CommentIssue,
} from "@/lib/evaluations/comment-quality";

import { CommentGuidance } from "./CommentGuidance";

/**
 * Sonar — one comment field of the evaluation form: a question's, or the
 * one at the end of a section (M0046). The same field for both, so the
 * limit, the counter, the quality filter's message and the guidance never
 * differ between them.
 *
 * The text lives in the form's state until the final submit; this
 * component stores nothing.
 */
export function CommentField({
  label,
  required,
  value,
  onChange,
  issue,
  showRequiredError,
  showGuidance,
}: {
  label: string;
  /** The cycle requires this comment. */
  required: boolean;
  value: string;
  onChange: (text: string) => void;
  /** What the quality filter found in the text, if anything. */
  issue: CommentIssue | undefined;
  /** The person tried to send with this required comment empty. */
  showRequiredError: boolean;
  /** How to write without giving the author away. Moot when the evaluation
   *  is identified (the self-assessment). */
  showGuidance: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <label className="text-sm text-text-secondary">
          {label}{" "}
          {required ? (
            <span className="text-[var(--color-danger)]">(obrigatório)</span>
          ) : (
            <span className="text-text-tertiary">(opcional)</span>
          )}
        </label>
        {showGuidance && <CommentGuidance />}
      </div>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        // The field stops here, so the server never refuses a comment for
        // its length (it accepts up to 1000).
        maxLength={MAX_COMMENT_LENGTH}
        placeholder="O comportamento que você observou, o efeito dele e uma sugestão."
        aria-label={label}
        aria-invalid={issue ? true : undefined}
        className={`rounded-[var(--radius-md)] border bg-surface-card px-3 py-2 text-sm text-text-primary focus:outline-none ${
          issue
            ? "border-[var(--color-danger)]"
            : "border-border-subtle focus:border-sonar-500"
        }`}
      />
      <span className="self-end text-xs text-text-tertiary">
        {value.length} / {MAX_COMMENT_LENGTH}
      </span>
      {showRequiredError && (
        <p className="text-xs text-[var(--color-danger)]">
          Este comentário é obrigatório neste ciclo.
        </p>
      )}
      {issue && (
        <p className="text-xs text-[var(--color-danger)]">
          {describeCommentIssue(issue, value)}
        </p>
      )}
    </div>
  );
}
