import { z } from "zod";

/**
 * Validation schemas for the Categorias de Avaliadores CRUD.
 *
 * Server-side (the actions import these). Mirrors the colaboradores
 * schema discipline. Field rules follow the DB constraints (M0014,
 * src/db/schema/evaluator_role_categories.ts):
 *   - slug: persisted into responses.evaluator_role (Etapa C), so it
 *     must stay a stable lowercase identifier. 1-50, [a-z0-9_].
 *   - hierarchy_level: the cascade axis (ANONYMITY.md §3.5). DB only
 *     enforces >= 0; we also cap at 100 so the axis stays sane.
 *   - display_name: the label shown in reports. 1-50, free text.
 *
 * `companyId` appears on Create only as the super_admin target-company
 * selector — validated as a UUID, then re-checked against the real
 * company list in the action (a UUID shape check is not auth). admin's
 * company comes from the session and any submitted value is ignored.
 *
 * On Update, slug + hierarchy_level are optional: for SYSTEM rows the
 * form sends neither (they're locked) and the action ignores them; for
 * customs the form sends both and the action requires them.
 */

const SLUG_PATTERN = /^[a-z0-9_]+$/;

const displayNameField = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório.")
  .max(50, "Máximo 50 caracteres.");

const slugField = z
  .string()
  .trim()
  .min(1, "Identificador é obrigatório.")
  .max(50, "Máximo 50 caracteres.")
  .regex(SLUG_PATTERN, "Use apenas letras minúsculas, números e _.");

const hierarchyLevelField = z.coerce
  .number({ message: "Informe um número." })
  .int("Use um número inteiro.")
  .min(0, "Mínimo 0.")
  .max(100, "Máximo 100.");

export const CreateCategorySchema = z.object({
  displayName: displayNameField,
  slug: slugField,
  hierarchyLevel: hierarchyLevelField,
  companyId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.uuid("Empresa inválida.").optional(),
  ),
});

export const UpdateCategorySchema = z.object({
  id: z.uuid("Categoria inválida."),
  displayName: displayNameField,
  // Honored only for non-system rows (the action enforces this).
  slug: slugField.optional(),
  hierarchyLevel: hierarchyLevelField.optional(),
});

export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;
