import { z } from "zod";

/**
 * Validation for the Modelos CRUD. Field rules follow the DB
 * constraints (M0014 + M0019, src/db/schema/templates.ts and
 * src/db/schema/template_sections.ts):
 *   - name: 1-100, unique per company (DB enforces uniqueness +
 *     not-empty via the templates_company_id_name_unique +
 *     templates_name_not_empty checks).
 *   - description: optional, 0-500 (nullable text in the DB).
 *   - sections: at least one entry, each with a uuid and a positive
 *     integer weight (DB CHECK template_sections_weight_positive
 *     mirrors `weight > 0`; admin form keeps the upper bound generous
 *     so admins can express ratios like 100/200 without surprise).
 *
 * Form payload encoding: the section array travels as a single hidden
 * `sectionsJson` field (FormData has no clean array support). The
 * action runs JSON.parse before this schema runs.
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

const weightField = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce
    .number({ message: "Informe um peso." })
    .int("Use um número inteiro.")
    .min(1, "Peso mínimo 1.")
    .max(1000, "Peso máximo 1000."),
);

const sectionEntry = z.object({
  sectionId: z.uuid("Seção inválida."),
  weight: weightField,
});

const sectionsArray = z
  .array(sectionEntry)
  .min(1, "Inclua pelo menos uma seção.")
  .max(50, "Máximo 50 seções por modelo.")
  .superRefine((arr, ctx) => {
    const seen = new Set<string>();
    arr.forEach((entry, i) => {
      if (seen.has(entry.sectionId)) {
        ctx.addIssue({
          code: "custom",
          path: [i, "sectionId"],
          message: "Seção repetida.",
        });
      }
      seen.add(entry.sectionId);
    });
  });

export const CreateTemplateSchema = z.object({
  name: nameField,
  description: descriptionField,
  // super_admin's target company; admin's is the session (ignored).
  companyId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.uuid("Empresa inválida.").optional(),
  ),
  sections: sectionsArray,
});

export const UpdateTemplateSchema = z.object({
  id: z.uuid("Modelo inválido."),
  name: nameField,
  description: descriptionField,
  sections: sectionsArray,
});

export type CreateTemplateInput = z.infer<typeof CreateTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof UpdateTemplateSchema>;
export type SectionPickerEntry = z.infer<typeof sectionEntry>;
