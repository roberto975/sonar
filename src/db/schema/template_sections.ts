/**
 * Sonar — template_sections JUNCTION table.
 *
 * Links a `template` to the `sections` it includes, with a
 * `display_order` integer for UI ordering. Composite PK
 * `(template_id, section_id)` mirrors `template_questions`: no
 * surrogate id, the natural pair both keys the row and structurally
 * rejects "same section added twice to the same template".
 *
 * Why this junction exists:
 *   In M0006 the only template ↔ content link was via
 *   `template_questions` (template chose questions; section was
 *   inferred from each question's section_id). The 360 model (PRODUCT.md
 *   §2.3 "Criar ciclo") needs admins to compose a template by
 *   PICKING SECTIONS first (then deciding which of each section's
 *   questions are included via template_questions). Without
 *   template_sections, "section in template" had no first-class row
 *   — the rendering had to derive it from the set of question rows,
 *   which is fragile (an empty section would silently disappear).
 *
 * Tenant scope DERIVED via template_id → templates.company_id. RLS
 * recursiva via subqueries (ANONYMITY.md §3.8.1) — same shape as
 * `template_questions` and `questions`.
 *
 * `display_order` is a plain `integer` with NO unique constraint per
 * (template_id, display_order). Matches the M0006 decision recorded
 * in template_questions.position: UI inserts new rows with generous
 * spacing (100, 200, 300, …) so 150 lands between 100 and 200 without
 * renumbering anything. Two sections with identical display_order is
 * not a bug (UI breaks ties by id or created_at).
 *
 * Naming note: this table uses `display_order`, the older
 * `template_questions` uses `position`. The convention going forward
 * is `display_order` (clearer); `position` stays on the existing
 * table to avoid migration churn. The two coexist; uniformization is
 * a cosmetic refactor not worth doing alone.
 *
 * Cascades:
 *   - template_id ON DELETE CASCADE — the junction is subordinate to
 *     the template (mirrors template_questions).
 *   - section_id ON DELETE RESTRICT — sections outlive any single
 *     template; they are soft-deleted via sections.is_active, not
 *     hard-removed.
 *
 * No `updated_at` / no trigger — display_order updates are the only
 * mutation and don't warrant per-row audit (same rationale as
 * template_questions).
 */

import {
  integer,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { sections } from "./sections";
import { templates } from "./templates";

export const templateSections = pgTable(
  "template_sections",
  {
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "restrict" }),
    displayOrder: integer("display_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.sectionId] }),
  ],
);

export type TemplateSection = typeof templateSections.$inferSelect;
export type NewTemplateSection = typeof templateSections.$inferInsert;
