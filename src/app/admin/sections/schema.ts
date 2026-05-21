import { z } from "zod";

/**
 * Validation for the Seções CRUD. Field rules follow the DB
 * constraints (M0014, src/db/schema/sections.ts):
 *   - name: 1-100, unique per company (DB enforces uniqueness +
 *     not-empty; we trim and bound length here).
 *   - description: optional, 0-500 (nullable text in the DB).
 *   - displayOrder: optional integer >= 0. When omitted on create the
 *     action auto-assigns max+10.
 */

const nameField = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório.")
  .max(100, "Máximo 100 caracteres.");

const descriptionField = z.preprocess(
  (v) => {
    if (typeof v !== "string") return undefined;
    const trimmed = v.trim();
    return trimmed === "" ? undefined : trimmed;
  },
  z.string().max(500, "Máximo 500 caracteres.").optional(),
);

const displayOrderField = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce
    .number({ message: "Informe um número." })
    .int("Use um número inteiro.")
    .min(0, "Mínimo 0.")
    .max(100000, "Valor muito alto.")
    .optional(),
);

export const CreateSectionSchema = z.object({
  name: nameField,
  description: descriptionField,
  displayOrder: displayOrderField,
  // super_admin's target company; admin's is the session (ignored).
  companyId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.uuid("Empresa inválida.").optional(),
  ),
});

export const UpdateSectionSchema = z.object({
  id: z.uuid("Seção inválida."),
  name: nameField,
  description: descriptionField,
  displayOrder: displayOrderField,
});

export type CreateSectionInput = z.infer<typeof CreateSectionSchema>;
export type UpdateSectionInput = z.infer<typeof UpdateSectionSchema>;
