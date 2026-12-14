/**
 * Sonar — the comment at the end of each section (M0046, board request
 * 14/12/2026). PURE; shared by the response form and the server.
 *
 * A cycle carries one setting, `cycles.section_comments`:
 *   - "off": no field. Every cycle started before M0046.
 *   - "optional": each section ends with a comment field that may stay
 *     empty. The default for new cycles.
 *   - "required": the field must be filled in every section.
 * It is independent of the per-question comment and of its own toggle
 * (`cycles.comments_required`).
 *
 * The text is stored like a question's comment and under the same rules
 * (pending_submissions.ts, responses.ts): no evaluator id, shuffled and
 * grouped at close. The quality filter also treats it like any other
 * comment of the evaluation, in one list (`keyedComments`), so repeating a
 * question's comment as the section comment is caught as a duplicate.
 */

export const SECTION_COMMENT_MODES = ["off", "optional", "required"] as const;
export type SectionCommentMode = (typeof SECTION_COMMENT_MODES)[number];

/** The stored setting as a mode. An unknown value shows no field. */
export function toSectionCommentMode(value: string | null): SectionCommentMode {
  return SECTION_COMMENT_MODES.find((mode) => mode === value) ?? "off";
}

/** How the setting reads on the cycle's page and in the report's details. */
export const SECTION_COMMENT_LABELS: Record<SectionCommentMode, string> = {
  off: "Sem campo",
  optional: "Opcional",
  required: "Obrigatório",
};

/** The wizard's "obrigatório por seção" toggle as the stored setting. A
 *  cycle created by the wizard always has the field; the toggle decides
 *  whether it must be filled. */
export function sectionCommentModeFor(required: boolean): SectionCommentMode {
  return required ? "required" : "optional";
}

/** Key of a section's comment in the quality filter's list. Question
 *  comments use the question id, a UUID, so the two never collide. */
export function sectionCommentKey(sectionId: string): string {
  return `section:${sectionId}`;
}

/** Every comment of one evaluation, keyed for `checkComments`. */
export function keyedComments(input: {
  answers: { questionId: string; comment: string | null }[];
  sectionComments: { sectionId: string; comment: string }[];
}): { key: string; text: string }[] {
  return [
    ...input.answers.map((answer) => ({
      key: answer.questionId,
      text: answer.comment ?? "",
    })),
    ...input.sectionComments.map((entry) => ({
      key: sectionCommentKey(entry.sectionId),
      text: entry.comment,
    })),
  ];
}

/**
 * Whether the section comments sent with an evaluation fit the cycle's
 * setting. `sectionIds`: the sections of the respondent's questionnaire,
 * from the cycle's snapshot (never from the client). Returns what is wrong,
 * or null.
 */
export function sectionCommentsProblem(input: {
  mode: SectionCommentMode;
  sectionIds: ReadonlySet<string>;
  /** Trimmed text by section id; empty or absent = not written. */
  commentBySectionId: ReadonlyMap<string, string>;
}): string | null {
  const written = [...input.commentBySectionId].filter(
    ([, comment]) => comment.trim() !== "",
  );
  if (input.mode === "off") {
    return written.length > 0
      ? "Este ciclo não tem comentário por seção."
      : null;
  }
  if (written.some(([sectionId]) => !input.sectionIds.has(sectionId))) {
    return "Há comentário de uma seção que não faz parte desta avaliação.";
  }
  if (input.mode === "required") {
    const writtenIds = new Set(written.map(([sectionId]) => sectionId));
    const missing = [...input.sectionIds].some((id) => !writtenIds.has(id));
    if (missing) return "Há comentário(s) de seção obrigatório(s) em branco.";
  }
  return null;
}
