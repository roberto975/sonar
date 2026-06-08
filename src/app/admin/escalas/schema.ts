import { z } from "zod";

/**
 * Validation for the Escalas (answer scales) CRUD.
 *
 * Server-side (the actions import these). Mirrors the categorias schema
 * discipline. Field rules follow the DB constraints (M0025,
 * src/db/schema/scales.ts):
 *   - name: shown in the wizard selector + frozen onto the cycle. 1-60.
 *     UNIQUE per company (scales_company_id_name_unique).
 *   - labels: EXACTLY 5 ordered, each non-empty — mirrors the
 *     function-based CHECK scales_labels_valid. Index 0 → score 1 …
 *     index 4 → score 5. The form posts five inputs named `labels`, so
 *     the action reads them with formData.getAll("labels").
 *
 * `companyId` is the super_admin create-only target-company selector
 * (UUID shape here; re-checked against the real list in the action —
 * a shape check is not auth). admin's company comes from the session.
 *
 * System scales are view-only (decision 2026-06-08): there is no Update
 * path for them, so there is no "locked field" branch like categorias
 * has — the action rejects any write to an is_system row outright.
 */

const nameField = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório.")
  .max(60, "Máximo 60 caracteres.");

const labelField = z
  .string()
  .trim()
  .min(1, "Preencha todos os 5 rótulos.")
  .max(60, "Máximo 60 caracteres por rótulo.");

const labelsField = z
  .array(labelField)
  .length(5, "A escala precisa de exatamente 5 rótulos.");

export const CreateScaleSchema = z.object({
  name: nameField,
  labels: labelsField,
  companyId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.uuid("Empresa inválida.").optional(),
  ),
});

export const UpdateScaleSchema = z.object({
  id: z.uuid("Escala inválida."),
  name: nameField,
  labels: labelsField,
});

export type CreateScaleInput = z.infer<typeof CreateScaleSchema>;
export type UpdateScaleInput = z.infer<typeof UpdateScaleSchema>;
