import { z } from "zod";

import { CYCLE_PURPOSE_MAX_LENGTH } from "@/lib/cycles/purpose";
import { sectionCommentModeFor } from "@/lib/evaluations/section-comments";
import {
  parseEndDateBRT,
  parseStartDateBRT,
  startOfTodayBRT,
  toDateInputBRT,
} from "@/lib/dates";
import {
  MAX_RELEASE_GAP_DAYS,
  MIN_RELEASE_GAP_DAYS,
  releaseYmd,
} from "@/lib/reports/release";

const RELEASE_GAP_MESSAGE = `Informe de ${MIN_RELEASE_GAP_DAYS} a ${MAX_RELEASE_GAP_DAYS} dias.`;

/**
 * Validation for the cycle creation wizard at /admin/ciclos.
 *
 * One Zod schema per wizard step, all re-run server-side in
 * `updateCycleStep` even though they're also enforced by the
 * client-side form — the server is the source of truth and the only
 * thing standing between draft_state and a malformed JSON blob.
 *
 * The DraftState shape (DraftStateSchema below) is what actually
 * lives in `cycles.draft_state` (M0020). Every server action that
 * reads the column parses through this schema, so downstream code
 * (the activation expansion, the resume-step logic) can treat the
 * payload as already-validated.
 *
 * Field rules mirror the DB constraints
 * (src/db/schema/cycles.ts):
 *   - name: 1-100, not-empty (cycles_name_not_empty).
 *   - description (the cycle's purpose): required, 1-500. The column is
 *     nullable text; the requirement is this schema's (decision 14/12/2026).
 *   - evaluationPeriodStart < evaluationPeriodEnd
 *     (cycles_evaluation_period_ordered).
 *   - responseWindowStart < responseWindowEnd
 *     (cycles_response_window_ordered).
 *   - responseWindowStart >= evaluationPeriodEnd
 *     (cycles_response_after_evaluation): "you can't answer about Q1
 *     before Q1 ends".
 */

const nameField = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório.")
  .max(100, "Máximo 100 caracteres.");

const PURPOSE_REQUIRED_MESSAGE = "Explique o propósito do ciclo.";

/**
 * The cycle's purpose (`cycles.description`), required since 14/12/2026
 * (src/lib/cycles/purpose.ts). The column stays nullable for cycles
 * started before that.
 */
const purposeField = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() : ""),
  z
    .string()
    .min(1, PURPOSE_REQUIRED_MESSAGE)
    .max(
      CYCLE_PURPOSE_MAX_LENGTH,
      `Máximo ${CYCLE_PURPOSE_MAX_LENGTH} caracteres.`,
    ),
);

// The form submits calendar dates as YYYY-MM-DD. Parse them in Brasília time,
// NOT as UTC midnight — see src/lib/dates.ts for the bug this fixes. START
// dates land at 00:00 BRT; END dates at 23:59:59.999 BRT so the selected day
// is fully inclusive ("fim 30/06" = open through all of 30/06 in Brasília).
function brtDateField(boundary: "start" | "end") {
  const parse = boundary === "start" ? parseStartDateBRT : parseEndDateBRT;
  return z.preprocess((v) => {
    if (v instanceof Date) return v;
    if (typeof v !== "string" || v.trim() === "") return undefined;
    const parsed = parse(v.trim());
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }, z.date({ message: "Data inválida." }));
}

const startDateField = brtDateField("start");
const endDateField = brtDateField("end");

const boolField = z.preprocess((v) => {
  if (typeof v === "boolean") return v;
  if (v === "true" || v === "on" || v === "1") return true;
  if (v === "false" || v === "off" || v === "0" || v == null || v === "") {
    return false;
  }
  return v;
}, z.boolean());

/**
 * Step 1 — dados básicos do ciclo.
 *
 * Date ordering mirrors the DB CHECK constraints so the form rejects
 * the same combinations the DB would reject, but earlier and with
 * friendlier copy.
 */
export const Step1Schema = z
  .object({
    name: nameField,
    description: purposeField,
    evaluationPeriodStart: startDateField,
    evaluationPeriodEnd: endDateField,
    responseWindowStart: startDateField,
    responseWindowEnd: endDateField,
    commentsRequired: boolField,
    // The comment at the end of each section (M0046): a cycle created here
    // always has the field; this toggle makes it required.
    sectionCommentsRequired: boolField,
    hasSelfAssessment: boolField,
    scaleId: z.uuid("Selecione uma escala válida."),
    // Report release (M0041): days after the window's last day (decision
    // 09/12/2026). The instant stored in the cycle is derived below.
    releaseGapDays: z.coerce
      .number({ message: RELEASE_GAP_MESSAGE })
      .int(RELEASE_GAP_MESSAGE)
      .min(MIN_RELEASE_GAP_DAYS, RELEASE_GAP_MESSAGE)
      .max(MAX_RELEASE_GAP_DAYS, RELEASE_GAP_MESSAGE),
  })
  .superRefine((v, ctx) => {
    if (v.evaluationPeriodStart >= v.evaluationPeriodEnd) {
      ctx.addIssue({
        code: "custom",
        path: ["evaluationPeriodEnd"],
        message: "O fim do período avaliado deve ser após o início.",
      });
    }
    // The evaluated period is retrospective by definition — you reflect on
    // work that already happened (PRODUCT.md §3.10; smoke-test finding
    // 2026-06-12). The UI caps the pickers at yesterday; this is the
    // server-side mirror. endDateField parses the form's YYYY-MM-DD as the
    // last instant of that day in BRT, so the period is invalid only if it
    // includes today — i.e. its end is at-or-after the start of today in BRT.
    // Also surfaces on Tela 1 what the DB CHECK chain would only reject at
    // activation (window opens at now() and must be ≥ the evaluated end).
    {
      const startOfToday = startOfTodayBRT();
      if (v.evaluationPeriodEnd >= startOfToday) {
        ctx.addIssue({
          code: "custom",
          path: ["evaluationPeriodEnd"],
          message:
            "O período avaliado precisa já ter terminado — escolha datas anteriores a hoje.",
        });
      }
    }
    if (v.responseWindowStart >= v.responseWindowEnd) {
      ctx.addIssue({
        code: "custom",
        path: ["responseWindowEnd"],
        message: "O fim da janela de resposta deve ser após o início.",
      });
    }
    if (v.responseWindowStart < v.evaluationPeriodEnd) {
      ctx.addIssue({
        code: "custom",
        path: ["responseWindowStart"],
        message:
          "A janela de resposta deve começar após o fim do período avaliado.",
      });
    }
  })
  // The release instant: 00:00 BRT of the day `releaseGapDays` after the
  // window's last day. Derived here, never sent by the form, so it always
  // follows the window. A gap of at least 1 day keeps it after the window's
  // end (23:59:59.999 BRT), which the DB CHECK
  // cycles_report_release_after_window also requires.
  .transform((v) => ({
    ...v,
    reportReleaseAt: parseStartDateBRT(
      releaseYmd(toDateInputBRT(v.responseWindowEnd), v.releaseGapDays),
    ),
    // What cycles.section_comments stores: 'required' or 'optional'.
    sectionComments: sectionCommentModeFor(v.sectionCommentsRequired),
  }));

/** Step 2 — quem será avaliado. */
export const Step2Schema = z.object({
  evaluateeIds: z
    .array(z.uuid("Colaborador inválido."))
    .min(1, "Selecione pelo menos um avaliado.")
    .superRefine((arr, ctx) => {
      const seen = new Set<string>();
      arr.forEach((id, i) => {
        if (seen.has(id)) {
          ctx.addIssue({
            code: "custom",
            path: [i],
            message: "Avaliado repetido.",
          });
        }
        seen.add(id);
      });
    }),
});

/** Step 3 — categorias participantes (exclui 'self'). */
export const Step3Schema = z.object({
  participatingCategoryIds: z
    .array(z.uuid("Categoria inválida."))
    .min(1, "Selecione pelo menos uma categoria.")
    .superRefine((arr, ctx) => {
      const seen = new Set<string>();
      arr.forEach((id, i) => {
        if (seen.has(id)) {
          ctx.addIssue({
            code: "custom",
            path: [i],
            message: "Categoria repetida.",
          });
        }
        seen.add(id);
      });
    }),
});

/**
 * Step 4 — modelo por avaliado. The keys must cover 100% of the
 * evaluateeIds chosen in Step 2; the action enforces that
 * cross-step invariant because Zod alone can't see other steps.
 */
export const Step4Schema = z.object({
  templatesByEvaluatee: z.record(
    z.uuid("Avaliado inválido."),
    z.uuid("Modelo inválido."),
  ),
});

const respondentEntry = z.object({
  evaluatorId: z.uuid("Avaliador inválido."),
  categoryId: z.uuid("Categoria inválida."),
});

/**
 * Step 5 — avaliadores por avaliado. Each evaluatee needs ≥2
 * evaluators: with only one, the final-report quorum
 * (`getReportStatus` in src/lib/reports/status.ts requires ≥2
 * completed respondents to publish) is structurally impossible,
 * and shipping a cycle that can never produce a report is a
 * configuration bug, not a tradeoff. Self-assessment rows added
 * by the `populate_cycle_self_assignments` trigger do NOT count
 * toward this minimum — the rule is about peer/leader-style
 * respondents, and not every cycle has self-assessment turned on.
 *
 * The cardinality threshold *per category* (§3.5 class-grouping
 * cascade) is still a warning in Step6Review — the admin can ship a
 * 1-evaluator category and accept the cascade absorbing it.
 */
export const Step5Schema = z.object({
  respondentsByEvaluatee: z.record(
    z.uuid("Avaliado inválido."),
    z
      .array(respondentEntry)
      .min(2, "Cada avaliado precisa de pelo menos dois avaliadores.")
      .superRefine((arr, ctx) => {
        // One person can only evaluate the same evaluatee under a
        // single category per cycle — mirrors the DB unique constraint
        // cycle_assignments_cycle_evaluator_evaluatee_unique.
        const seen = new Set<string>();
        arr.forEach((entry, i) => {
          if (seen.has(entry.evaluatorId)) {
            ctx.addIssue({
              code: "custom",
              path: [i],
              message:
                "Cada avaliador só pode atuar em uma categoria por avaliado.",
            });
          }
          seen.add(entry.evaluatorId);
        });
      }),
  ),
});

/**
 * Step 5 — feedback owner per evaluatee (M0042). Kept apart from
 * Step5Schema so a draft saved before M0042 still parses its evaluators;
 * the "every evaluatee has one, who does not evaluate them" rule is
 * feedbackOwnerProblem (feedback-owner.ts), run by the save and the
 * activation.
 */
export const FeedbackOwnersSchema = z.record(
  z.uuid("Avaliado inválido."),
  z.uuid("Responsável inválido."),
);

/**
 * Full draft_state shape persisted in `cycles.draft_state`. Every
 * field is optional because the wizard fills them incrementally —
 * a draft just past Tela 2 has `evaluateeIds` but not
 * `templatesByEvaluatee`. `step` is the last confirmed step so the
 * wizard can resume from where the admin left off.
 *
 * Activation (`activateCycle`) re-parses through the per-step
 * schemas plus this one, and additionally enforces cross-step
 * invariants (templates cover all evaluatees; every evaluatee has
 * respondents; etc.) — see actions.ts.
 */
export const DraftStateSchema = z.object({
  evaluateeIds: z.array(z.uuid()).optional(),
  participatingCategoryIds: z.array(z.uuid()).optional(),
  templatesByEvaluatee: z.record(z.uuid(), z.uuid()).optional(),
  respondentsByEvaluatee: z
    .record(
      z.uuid(),
      z.array(
        z.object({
          evaluatorId: z.uuid(),
          categoryId: z.uuid(),
        }),
      ),
    )
    .optional(),
  feedbackOwnersByEvaluatee: z.record(z.uuid(), z.uuid()).optional(),
  step: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
  ]).optional(),
});

export type Step1Input = z.infer<typeof Step1Schema>;
export type Step2Input = z.infer<typeof Step2Schema>;
export type Step3Input = z.infer<typeof Step3Schema>;
export type Step4Input = z.infer<typeof Step4Schema>;
export type Step5Input = z.infer<typeof Step5Schema>;
export type DraftState = z.infer<typeof DraftStateSchema>;
export type RespondentEntry = z.infer<typeof respondentEntry>;
