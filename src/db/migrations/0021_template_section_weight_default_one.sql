-- Sonar — M0021: template_section weight default 10 → 1 + formula doc.
--
-- Two coupled changes driven by a client request on 2026-05-28:
--
--   1) The default weight drops from 10 to 1. Weights are relative, so
--      the *magnitude* never mattered — only the ratio between
--      sections does. Defaulting to 10 forced admins to type a number
--      they didn't choose; defaulting to 1 makes "equal weight across
--      sections" the natural starting point and reads cleaner in the
--      modelos form ("Engajamento: 1 / Liderança: 2" instead of "10 /
--      20"). Existing rows are untouched — this only affects future
--      INSERTs that omit the column.
--
--   2) The report formula description on `template_sections.weight` is
--      rewritten to match the new engine: scoring is **per question
--      with the section weight as a multiplier**, not normalize-each-
--      section-to-100%-then-average. Concretely:
--          final_grade = Σ (score_q × weight_section_of_q)
--                      / Σ (max_score_q × weight_section_of_q) × 100
--      Each question contributes raw points × its section weight to
--      both numerator and denominator. A section with twice the
--      weight makes every one of its questions count twice as much
--      per point — and sections with more questions naturally pull
--      more total influence (opposite of the old "normalize then
--      weight" formula, which made section-as-unit the basis of the
--      grade regardless of question count).
--
--      This is a doc change in the comment only; no engine code
--      consumes the formula yet (reporting lands in a later sprint).
--      But the comment is the closest thing to a spec we have, so it
--      stays accurate as the schema evolves.
--
-- No GRANT/REVOKE: nothing about the column shape, RLS, or grants
-- changed. The CHECK `weight > 0` from M0019 still applies.

ALTER TABLE "cycle_snapshot_template_sections" ALTER COLUMN "weight" SET DEFAULT 1;--> statement-breakpoint
ALTER TABLE "template_sections" ALTER COLUMN "weight" SET DEFAULT 1;--> statement-breakpoint

COMMENT ON COLUMN "template_sections"."weight" IS
    'Weight of this section inside the template, used by the report formula. Scoring is per-question with the section weight as a multiplier: final_grade = sum(score_q * weight_section_of_q) / sum(max_score_q * weight_section_of_q) * 100. Integer-positive (CHECK weight > 0). Default 1 — weights are relative, so 1 means "equal across sections" as the starting point.';--> statement-breakpoint

COMMENT ON COLUMN "cycle_snapshot_template_sections"."weight" IS
    'Frozen copy of template_sections.weight at the moment of cycle activation. Reports compute the final grade from this column — changing the pool weight afterwards does NOT rewrite history. Default 1 mirrors the pool column post-M0021.';
