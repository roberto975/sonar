"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { withTenant } from "@/db";
import { cycleReportMeta, reportReleases } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";
import { buildCycleResults, sendEmail } from "@/lib/email";
import { summarizeError } from "@/lib/error-summary";
import { audit } from "@/lib/logger";
import { findEarlyRelease } from "@/lib/reports/early-release";
import { findReleaseTarget } from "@/lib/reports/feedback-duty";
import { earlyReleaseBlock } from "@/lib/reports/release";
import { getReportStatus } from "@/lib/reports/status";

/**
 * Sonar — the feedback owner releases an evaluatee's report before the
 * cycle's date (M0047, board request 21/12/2026; docs/ANONYMITY.md §3.15,
 * CLAUDE.md §6 decision 9). PRIVACY-RELEVANT.
 *
 * A release changes WHEN the evaluatee reads, never WHAT: it inserts one
 * row in report_releases, and the read policies of responses and
 * cycle_report_meta admit the evaluatee from then on. Nothing about answers
 * is read or written here beyond the quorum verdict, which decides the
 * e-mail's wording.
 *
 * Who may: only the evaluatee's feedback owner. Three layers, last one
 * binding: findReleaseTarget (the same ownership check as the page),
 * earlyReleaseBlock (closed cycle, date still ahead, not released yet) and
 * the INSERT policy of report_releases, which repeats all of it in the
 * database and is the only way a row gets in. An admin who is not the
 * owner is refused by the first and by the last.
 *
 * Not undoable: sonar_app has no UPDATE or DELETE on the table.
 *
 * The evaluatee gets the results e-mail at once (the batch on the cycle's
 * date skips them, dispatch-results.ts). When there was no quorum the same
 * e-mail carries the honest "no report" variant. A failed send does not
 * undo the release: the owner is told, and the trail records it.
 */

export type ReleaseReportResult =
  | { ok: true; emailSent: boolean }
  | { ok: false; error: string };

const Ids = z.object({
  cycleId: z.string().uuid(),
  evaluateeId: z.string().uuid(),
});

const NOT_FOUND = "Devolutiva não encontrada.";
const BLOCK_MESSAGES = {
  cycle_open:
    "O ciclo ainda não foi encerrado. O relatório só existe depois do encerramento.",
  already_released: "Este relatório já foi liberado.",
  date_reached:
    "A data de liberação do ciclo já chegou: a pessoa já tem acesso ao próprio relatório.",
} as const;
const REFUSED =
  "Não foi possível liberar agora. Atualize a página e tente de novo.";

export async function releaseReportAction(
  formData: FormData,
): Promise<ReleaseReportResult> {
  const ctx = await getCompanyContext();
  const ids = Ids.safeParse({
    cycleId: formData.get("cycleId"),
    evaluateeId: formData.get("evaluateeId"),
  });
  if (!ids.success) return { ok: false, error: NOT_FOUND };
  const { cycleId, evaluateeId } = ids.data;

  // 1. Only this evaluatee's feedback owner gets a target at all.
  const target = await findReleaseTarget(ctx, cycleId, evaluateeId);
  if (!target) return { ok: false, error: NOT_FOUND };

  // 2. The same conditions the INSERT policy checks, for a readable answer.
  const { alreadyReleased, hasReport } = await readReleaseState(
    ctx,
    cycleId,
    evaluateeId,
  );
  const block = earlyReleaseBlock({
    cycleClosed: target.cycleStatus === "closed",
    release: {
      releaseAt: target.reportReleaseAt,
      releasedEarly: alreadyReleased,
      now: new Date(),
    },
  });
  if (block) return { ok: false, error: BLOCK_MESSAGES[block] };

  // 3. The row. RLS decides; ON CONFLICT makes a double click harmless.
  let inserted: boolean;
  try {
    const rows = await withTenant(ctx, (tx) =>
      tx
        .insert(reportReleases)
        .values({ cycleId, evaluateeId, releasedBy: ctx.userId })
        .onConflictDoNothing({
          target: [reportReleases.cycleId, reportReleases.evaluateeId],
        })
        .returning({ id: reportReleases.id }),
    );
    inserted = rows.length === 1;
  } catch (err) {
    console.error("[report-release] insert refused:", summarizeError(err));
    return { ok: false, error: REFUSED };
  }

  revalidatePath(`/devolutivas/${cycleId}/${evaluateeId}`);
  revalidatePath("/dashboard");
  revalidatePath("/admin");
  // A concurrent click got there first: that call notifies and logs.
  if (!inserted) return { ok: true, emailSent: true };

  const emailSent = await notifyEvaluatee(target, hasReport);
  // §3.11 external trail: who released whose report, never anything read.
  audit.reportReleasedEarly({
    cycleId,
    evaluateeId,
    releasedByUserId: ctx.userId,
    releasedByRole: ctx.role,
    hasReport,
    emailSent,
  });
  return { ok: true, emailSent };
}

/**
 * Whether a release row already exists and whether there is a report, both
 * as the owner reads them under RLS. No meta row (nobody answered about the
 * person) is "no report", as everywhere (src/lib/reports/status.ts).
 */
async function readReleaseState(
  ctx: CompanyContext,
  cycleId: string,
  evaluateeId: string,
): Promise<{ alreadyReleased: boolean; hasReport: boolean }> {
  return withTenant(ctx, async (tx) => {
    const releasedAt = await findEarlyRelease(tx, cycleId, evaluateeId);
    const [meta] = await tx
      .select({ quorumMet: cycleReportMeta.quorumMet })
      .from(cycleReportMeta)
      .where(
        and(
          eq(cycleReportMeta.cycleId, cycleId),
          eq(cycleReportMeta.evaluateeId, evaluateeId),
        ),
      )
      .limit(1);
    return {
      alreadyReleased: releasedAt !== null,
      hasReport:
        getReportStatus("closed", meta?.quorumMet ?? false) === "available",
    };
  });
}

/**
 * The results e-mail the evaluatee would get on the cycle's date, now. A
 * deactivated person gets none, like in the batch. Returns whether it went
 * out; the address and the error message never reach a log (CLAUDE.md §7).
 */
async function notifyEvaluatee(
  target: {
    evaluateeName: string;
    evaluateeEmail: string;
    evaluateeIsActive: boolean;
    companyName: string;
    cycleName: string;
  },
  hasReport: boolean,
): Promise<boolean> {
  if (!target.evaluateeIsActive) return false;
  try {
    const sent = await sendEmail({
      to: target.evaluateeEmail,
      ...buildCycleResults({
        evaluateeName: target.evaluateeName,
        companyName: target.companyName,
        cycleName: target.cycleName,
        hasReport,
      }),
    });
    return sent.success;
  } catch (err) {
    console.error("[report-release] e-mail failed:", summarizeError(err));
    return false;
  }
}
