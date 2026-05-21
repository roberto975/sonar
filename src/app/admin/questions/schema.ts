import { z } from "zod";

/**
 * Validation for the Perguntas CRUD. Field rules follow M0018:
 *   - text: 1-400 (DB enforces via questions_text_max_length +
 *     not_empty); we trim and bound here too.
 *   - sectionId: required uuid (the question's section; for super_admin
 *     it's already scoped to the in-view company by the select).
 *   - supportsComment: checkbox → boolean. Absent (unchecked) = false.
 *
 * No companyId field: questions carry no company_id — the section
 * implies the company, and RLS enforces the boundary.
 */

const textField = z
  .string()
  .trim()
  .min(1, "Texto é obrigatório.")
  .max(400, "Máximo 400 caracteres.");

// Checkbox: present ("on"/"true") → true, absent → false.
const supportsCommentField = z.preprocess(
  (v) => v === "on" || v === "true" || v === true,
  z.boolean(),
);

export const CreateQuestionSchema = z.object({
  text: textField,
  sectionId: z.uuid("Seção inválida."),
  supportsComment: supportsCommentField,
});

export const UpdateQuestionSchema = z.object({
  id: z.uuid("Pergunta inválida."),
  text: textField,
  sectionId: z.uuid("Seção inválida."),
  supportsComment: supportsCommentField,
});

export type CreateQuestionInput = z.infer<typeof CreateQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof UpdateQuestionSchema>;
