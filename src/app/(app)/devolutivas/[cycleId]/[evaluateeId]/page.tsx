import Link from "next/link";
import { notFound } from "next/navigation";

import { DevelopmentReport } from "@/app/(app)/relatorio/[cycleId]/DevelopmentReport";
import { Notice } from "@/app/(app)/relatorio/[cycleId]/ReportHeadline";
import { getCompanyContext } from "@/lib/auth/context";
import { formatDateBRT } from "@/lib/dates";
import { firstName } from "@/lib/format/names";
import { findFeedbackDuty } from "@/lib/reports/feedback-duty";
import { getEvaluateeReport, type ReportView } from "@/lib/reports/query";
import { hasIdentifiedOwner } from "@/lib/reports/reading-guide";

/**
 * Sonar — a report seen by its feedback owner (`/devolutivas/[cycleId]/
 * [evaluateeId]`, M0042; docs/ANONYMITY.md §3.16). PRIVACY-CRITICAL.
 *
 * Only the evaluatee's feedback owner gets past findFeedbackDuty (404
 * otherwise); RLS lets a member owner read these rows and nobody else's.
 * The owner reads from the close on, before the evaluatee's own release
 * date: that gap is for preparing the feedback conversation.
 *
 * The report components speak to the evaluatee ("você"); the page says so
 * at the top instead of rewording them. Same post-grouping data the
 * evaluatee will see, never anything per respondent.
 *
 * What the notice says about the owner's own answers depends on the cycle,
 * like the reading guide (src/lib/reports/reading-guide.ts): since
 * 14/12/2026 (M0045) they are anonymous and counted out of the floors of
 * the group they fall in; in cycles started before that, the report carries
 * the identified feedback-owner bucket with the owner's name.
 */
export default async function FeedbackReportPage(props: {
  params: Promise<{ cycleId: string; evaluateeId: string }>;
}) {
  const { cycleId, evaluateeId } = await props.params;
  const ctx = await getCompanyContext();

  const duty = await findFeedbackDuty(ctx, cycleId, evaluateeId);
  if (!duty) notFound();
  const view = await getEvaluateeReport(ctx, cycleId, evaluateeId);
  if (!view) notFound();

  const homeHref = ctx.role === "member" ? "/dashboard" : "/admin";
  const canDownload =
    view.status === "available" && view.data !== null && view.data.hasAnyNonSelf;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={homeHref}
          className="text-sm text-text-secondary hover:text-text-primary"
        >
          ← Voltar para o início
        </Link>
        {canDownload && (
          <a
            href={`/devolutivas/${cycleId}/${evaluateeId}/pdf`}
            className="rounded-[var(--radius-md)] border px-3 py-1.5 text-sm font-medium text-text-primary transition-opacity hover:opacity-80"
            style={{
              background: "color-mix(in oklab, var(--sonar-500) 8%, transparent)",
              borderColor:
                "color-mix(in oklab, var(--sonar-500) 30%, transparent)",
            }}
          >
            Baixar PDF
          </a>
        )}
      </div>

      <header className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
          Devolutiva
        </span>
        <h1 className="text-2xl font-semibold text-text-primary">
          {duty.evaluateeName}
          {duty.jobTitle && (
            <span className="font-normal text-text-secondary"> · {duty.jobTitle}</span>
          )}
        </h1>
        <p className="text-sm text-text-secondary">
          {duty.cycleName} · Período avaliado:{" "}
          {formatDateBRT(view.cycle.evaluationPeriodStart)}–
          {formatDateBRT(view.cycle.evaluationPeriodEnd)}
          {view.cycle.reportReleaseAt &&
            ` · ${firstName(duty.evaluateeName)} lê o próprio relatório em ${formatDateBRT(view.cycle.reportReleaseAt)}`}
        </p>
      </header>

      <FeedbackReportBody view={view} evaluateeName={duty.evaluateeName} />
    </div>
  );
}

function FeedbackReportBody({
  view,
  evaluateeName,
}: {
  view: ReportView;
  evaluateeName: string;
}) {
  const name = firstName(evaluateeName);
  if (view.status === "collecting") {
    return (
      <Notice tone="info" title="Relatório ainda não disponível">
        O ciclo ainda está em andamento. O relatório fica disponível para você
        assim que o ciclo for encerrado.
      </Notice>
    );
  }
  if (view.status === "unavailable") {
    return (
      <Notice tone="warning" title="Relatório não disponível para este ciclo">
        O ciclo foi encerrado sem o número mínimo de respondentes necessário
        para preservar o anonimato, então nenhum relatório foi gerado para{" "}
        {name}. Por design: preferimos não entregar resultados a arriscar
        identificar quem respondeu.
      </Notice>
    );
  }
  if (!view.data || !view.data.hasAnyNonSelf) {
    return (
      <Notice tone="info" title="Relatório sendo gerado">
        O ciclo foi encerrado e o relatório está sendo processado. Volte em
        instantes.
      </Notice>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Notice tone="info" title={`Você está vendo o relatório como ${name} vai vê-lo`}>
        Nos textos abaixo, “você” se refere a {name}.{" "}
        {hasIdentifiedOwner(view.buckets) ? (
          <>
            As avaliações dos outros avaliadores são agregadas e sem
            identificação, como para {name}; a sua aparece com o seu nome, como
            “Responsável pelo feedback”.
          </>
        ) : (
          <>
            Todas as avaliações aparecem agregadas e sem identificação, como
            para {name}, inclusive a sua, se você avaliou. Como você conhece as
            próprias respostas, o grupo em que elas entraram só aparece
            separado com pelo menos 3 pessoas além de você; com menos, ele é
            somado a outro grupo.
          </>
        )}
      </Notice>

      <DevelopmentReport
        data={view.data}
        buckets={view.buckets}
        finalScore={view.finalScore}
        scaleLabels={view.cycle.scaleLabels}
        lowReliabilityNote="além da autoavaliação"
      />
    </div>
  );
}
