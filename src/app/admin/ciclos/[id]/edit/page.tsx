import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";

import {
  getCycleAnyCompany,
  listActiveTemplates,
  listAvailableScales,
  listAvailableUsers,
  listParticipatingCategories,
} from "../../queries";
import { DraftStateSchema } from "../../schema";
import { WizardShell } from "../../components/WizardShell";

/**
 * Wizard host. The URL `/admin/ciclos/[id]/edit?step=N` is the only
 * way the wizard is reached — links from the listagem and the
 * `nextStep` returned by updateCycleStep* both target this route.
 *
 * Server responsibilities (all up-front so the client doesn't
 * round-trip per step):
 *   - Load the cycle by id alone (RLS scopes admin to its own
 *     tenant). Out-of-scope / non-draft → redirect.
 *   - Load the three pools (eligible users, active categories,
 *     active templates). Each is small (<100 rows) and the admin
 *     can move between steps freely, so loading once is cheaper
 *     than per-step round-trips.
 *   - Clamp the requested step to `draftState.step + 1`. Going
 *     forward past unconfirmed work would let the admin skip
 *     validation; going backward to any reached step is allowed.
 */
export default async function CycleEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;

  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    redirect("/dashboard");
  }

  const cycle = await getCycleAnyCompany(ctx, id);
  if (!cycle) {
    redirect("/admin/ciclos?error=not_found");
  }
  if (cycle.status !== "draft") {
    redirect(`/admin/ciclos/${id}`);
  }

  const draftParsed = DraftStateSchema.safeParse(cycle.draftState);
  const draftState = draftParsed.success ? draftParsed.data : {};

  const reached = draftState.step ?? 0;
  const requestedRaw =
    typeof sp.step === "string" ? Number.parseInt(sp.step, 10) : NaN;
  const requested = Number.isFinite(requestedRaw) ? requestedRaw : 1;
  const clamped = Math.max(1, Math.min(6, Math.min(requested, reached + 1)));
  const currentStep = clamped as 1 | 2 | 3 | 4 | 5 | 6;

  const [
    availableUsers,
    availableCategories,
    availableTemplates,
    availableScales,
  ] = await Promise.all([
    listAvailableUsers(ctx, cycle.companyId),
    listParticipatingCategories(ctx, cycle.companyId),
    listActiveTemplates(ctx, cycle.companyId),
    listAvailableScales(ctx, cycle.companyId),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <WizardShell
        cycle={{
          id: cycle.id,
          name: cycle.name,
          description: cycle.description,
          evaluationPeriodStart: cycle.evaluationPeriodStart.toISOString(),
          evaluationPeriodEnd: cycle.evaluationPeriodEnd.toISOString(),
          responseWindowStart: cycle.responseWindowStart.toISOString(),
          responseWindowEnd: cycle.responseWindowEnd.toISOString(),
          commentsRequired: cycle.commentsRequired,
          sectionCommentsRequired: cycle.sectionComments === "required",
          hasSelfAssessment: cycle.hasSelfAssessment,
          scaleId: cycle.scaleId,
          reportReleaseAt: cycle.reportReleaseAt?.toISOString() ?? null,
        }}
        draftState={draftState}
        currentStep={currentStep}
        maxReachedStep={(reached >= 1 ? reached : 1) as 1 | 2 | 3 | 4 | 5 | 6}
        availableUsers={availableUsers}
        availableCategories={availableCategories}
        availableTemplates={availableTemplates}
        availableScales={availableScales}
      />
    </div>
  );
}
