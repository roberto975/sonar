/**
 * Sonar — template_sections JUNCTION table.
 *
 * Links a `template` to the `sections` it includes, with a
 * `display_order` integer for UI ordering and a `weight` that drives
 * the final-grade formula. Composite PK `(template_id, section_id)`:
 * no surrogate id, the natural pair both keys the row and structurally
 * rejects "same section added twice to the same template".
 *
 * Composition model (post-M0019): a template picks SECTIONS and
 * assigns each a weight; every active question of a picked section is
 * implicitly included. There is no per-template question selection —
 * the old `template_questions` junction was removed when this model
 * was adopted (PRODUCT.md §2.3 "Criar ciclo").
 *
 * Tenant scope DERIVED via template_id → templates.company_id. RLS
 * recursiva via subqueries (ANONYMITY.md §3.8.1).
 *
 * `display_order` is a plain `integer` with NO unique constraint per
 * (template_id, display_order). UI inserts new rows with generous
 * spacing (100, 200, 300, …) so 150 lands between 100 and 200 without
 * renumbering anything. Two sections with identical display_order is
 * not a bug (UI breaks ties by id or created_at).
 *
 * `weight` is a positive integer (DB-level CHECK `weight > 0`) with
 * DEFAULT 1. The report formula is **per-question, with the section
 * weight as a multiplier** — not normalize-by-section then aggregate:
 *   final_grade = Σ (score_q × weight_section_of_q)
 *               / Σ (max_score_q × weight_section_of_q) × 100
 * In other words, each question contributes raw points × its section
 * weight to both numerator and denominator. A section with twice the
 * weight makes every one of its questions count twice as much per
 * point, so sections with more questions naturally pull more total
 * influence — opposite of the old "normalize each section to 100%
 * then weight" approach (changed 2026-05-28 at client request).
 * Integer-only, no decimals — the admin form must reject letters and
 * non-integers. The same column lives on
 * `cycle_snapshot_template_sections` so cycle reports are immune to
 * post-activation weight tuning.
 *
 * Cascades:
 *   - template_id ON DELETE CASCADE — the junction is subordinate to
 *     the template.
 *   - section_id ON DELETE RESTRICT — sections outlive any single
 *     template; they are soft-deleted via sections.is_active, not
 *     hard-removed.
 *
 * No `updated_at` / no trigger — display_order and weight updates are
 * the only mutations and don't warrant per-row audit.
 */

import { sql } from "drizzle-orm";
import {
  check,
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
    weight: integer("weight").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.sectionId] }),
    check(
      "template_sections_weight_positive",
      sql`${table.weight} > 0`,
    ),
  ],
);

export type TemplateSection = typeof templateSections.$inferSelect;
export type NewTemplateSection = typeof templateSections.$inferInsert;
