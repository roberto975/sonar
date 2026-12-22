import Link from "next/link";

import { type ReportBucketMeta } from "@/lib/anonymity/response-planning";
import { type ReportData } from "@/lib/reports/aggregate";
import {
  computeHighlights,
  convergenceSummary,
  type GapItem,
  type HighlightItem,
  type ReportHighlights,
} from "@/lib/reports/highlights";
import { type ReportFinalScore } from "@/lib/reports/query";
import {
  hasIdentifiedOwner,
  READING_GUIDE_TITLE,
  readingGuide,
} from "@/lib/reports/reading-guide";

import { ReportExplorer } from "./ReportExplorer";
import { HeadlineCards, Notice } from "./ReportHeadline";

/**
 * Sonar — body of an available 360 report, in the development-first order
 * the board asked for on 07/12/2026 (item 8a):
 *   1. "Como ler este relatório", open on every visit, closed with a click;
 *   2. highlights: strengths, opportunities, then self vs group
 *      (convergences before gaps, board request 21/12/2026);
 *   3. composition and section detail (ReportExplorer);
 *   4. final score and self-assessment, smaller, at the end.
 * The PDF (src/lib/reports/pdf/ReportPdf.tsx) follows the same order.
 *
 * Shared by "Meu relatório" and the feedback owner's page. PRIVACY: renders
 * only the post-grouping ReportView; the highlights re-read the same data
 * (src/lib/reports/highlights.ts) and expose nothing new.
 */
export function DevelopmentReport({
  data,
  buckets,
  finalScore,
  scaleLabels,
  lowReliabilityNote,
}: {
  data: ReportData;
  buckets: ReportBucketMeta[];
  finalScore: ReportFinalScore | null;
  scaleLabels: string[] | null;
  /** How the low-reliability caveat names the self-assessment. */
  lowReliabilityNote: string;
}) {
  return (
    <div className="flex flex-col gap-8">
      <ReadingGuide identifiedOwner={hasIdentifiedOwner(buckets)} />

      {data.lowReliability && (
        <Notice tone="warning" title="Resultado baseado em poucos respondentes">
          Este relatório reúne menos de 4 avaliadores ({lowReliabilityNote}).
          Leia os números como{" "}
          <strong className="text-text-primary">indicativos</strong>, não como
          uma medida precisa: com poucos respondentes, uma única opinião pesa
          muito na média.
        </Notice>
      )}

      <Highlights data={data} />

      {/* Composition banner + bucket filter + charts + section detail. The
          filter only re-slices these charts, never the highlights above or
          the final result below. */}
      <section className="flex flex-col gap-4">
        <SectionTitle
          title="Detalhamento"
          subtitle="Quem te avaliou, as médias por seção e cada pergunta, com os comentários."
        />
        <ReportExplorer data={data} buckets={buckets} />
      </section>

      {finalScore && finalScore.evaluators !== null && (
        <section className="flex flex-col gap-3">
          <SectionTitle
            title="Resultado geral"
            subtitle="A nota final resume as médias numa escala de 0 a 100, com o peso de cada seção. A autoavaliação fica de fora dela."
          />
          <HeadlineCards score={finalScore} />
        </section>
      )}

      {scaleLabels && scaleLabels.length === 5 && (
        <p className="text-xs text-text-tertiary">
          Escala: 1 = {scaleLabels[0]} … 5 = {scaleLabels[4]}.
        </p>
      )}
    </div>
  );
}

/** Native <details open>: open on every visit (no state kept), one click on
 *  the summary closes it; works without JavaScript. */
function ReadingGuide({ identifiedOwner }: { identifiedOwner: boolean }) {
  return (
    <details
      open
      className="group rounded-[var(--radius-md)] border px-4 py-3"
      style={{
        background: "color-mix(in oklab, var(--sonar-500) 6%, transparent)",
        borderColor: "color-mix(in oklab, var(--sonar-500) 26%, transparent)",
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="text-sm font-semibold text-text-primary">
          {READING_GUIDE_TITLE}
        </span>
        <span className="text-xs font-medium text-sonar-700">
          <span className="hidden group-open:inline">Fechar</span>
          <span className="group-open:hidden">Abrir</span>
        </span>
      </summary>
      <dl className="mt-3 flex flex-col gap-3 border-t border-border-subtle pt-3">
        {readingGuide({ identifiedOwner }).map((item) => (
          <div key={item.title} className="flex flex-col gap-0.5">
            <dt className="text-sm font-medium text-text-primary">{item.title}</dt>
            <dd className="text-sm text-text-secondary">{item.text}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-text-tertiary">
        Por que os resultados não devem pesar em promoção ou remuneração:{" "}
        <Link
          href="/docs/uso-administrativo"
          className="font-medium text-sonar-700 underline underline-offset-2"
        >
          uso administrativo
        </Link>
        .
      </p>
    </details>
  );
}

function Highlights({ data }: { data: ReportData }) {
  const highlights = computeHighlights(data);
  if (highlights.strengths.length === 0) return null;

  return (
    <section className="flex flex-col gap-4">
      <SectionTitle
        title="Destaques"
        subtitle="As médias dos avaliadores por pergunta, de 1 a 5."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <HighlightList
          title="Pontos fortes"
          hint="Onde os seus avaliadores te veem mais forte."
          items={highlights.strengths}
        />
        <HighlightList
          title="Oportunidades"
          hint="Onde as médias ficaram mais baixas: bons pontos para conversar e desenvolver."
          items={highlights.opportunities}
          empty="Nenhuma pergunta ficou abaixo das demais."
        />
      </div>
      {highlights.comparableCount > 0 && (
        <ConvergenceList highlights={highlights} />
      )}
      {highlights.hasSelf && <GapList items={highlights.gaps} />}
    </section>
  );
}

function HighlightList({
  title,
  hint,
  items,
  empty,
}: {
  title: string;
  hint: string;
  items: HighlightItem[];
  /** Shown when the list is empty (never the case for strengths). */
  empty?: string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
      <div>
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        <p className="text-xs text-text-tertiary">{hint}</p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-text-secondary">{empty}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.questionId} className="flex items-start justify-between gap-3">
              <QuestionLabel item={item} />
              <span className="shrink-0 text-sm font-semibold text-text-primary">
                {formatMean(item.mean)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Where the self-assessment and the evaluators' mean agree (board request
 *  21/12/2026). The count comes first: with few evaluators many questions
 *  tie, and "7 de 12" says more than any 3 of them. */
function ConvergenceList({ highlights }: { highlights: ReportHighlights }) {
  const { convergences, convergenceCount } = highlights;
  const summary = convergenceSummary(highlights, "a sua autoavaliação");
  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
      <div>
        <h3 className="text-sm font-semibold text-text-primary">
          Sua visão e a do grupo: convergências
        </h3>
        <p className="text-xs text-text-tertiary">
          {summary}
          {convergenceCount > convergences.length &&
            ` Abaixo, as ${convergences.length} mais próximas.`}
        </p>
      </div>
      {convergences.length > 0 && (
        <ol className="flex flex-col gap-2">
          {convergences.map((item) => (
            <li key={item.questionId} className="flex items-start justify-between gap-3">
              <QuestionLabel item={item} />
              <span className="shrink-0 text-right text-xs text-text-secondary">
                Você {formatMean(item.self)} · Avaliadores {formatMean(item.mean)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function GapList({ items }: { items: GapItem[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3">
      <div>
        <h3 className="text-sm font-semibold text-text-primary">
          Sua visão e a do grupo: divergências
        </h3>
        <p className="text-xs text-text-tertiary">
          As perguntas em que a sua autoavaliação mais se afastou da média dos
          avaliadores (mais de meio ponto).
        </p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-text-secondary">
          Em todas as perguntas, a sua autoavaliação ficou a até meio ponto da
          média dos avaliadores.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.questionId} className="flex items-start justify-between gap-3">
              <QuestionLabel item={item} />
              <span className="shrink-0 text-right text-xs text-text-secondary">
                Você {formatMean(item.self)} · Avaliadores {formatMean(item.mean)}
                <br />
                {item.gap > 0 ? "você se vê acima" : "o grupo te vê acima"}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function QuestionLabel({ item }: { item: HighlightItem }) {
  return (
    <span className="flex flex-col">
      <span className="text-sm text-text-primary">{item.questionText}</span>
      <span className="text-xs text-text-tertiary">{item.sectionName}</span>
    </span>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h2 className="text-base font-semibold text-text-primary">{title}</h2>
      <p className="text-sm text-text-secondary">{subtitle}</p>
    </div>
  );
}

/** One decimal, pt-BR comma (same as the section detail). */
function formatMean(value: number): string {
  return value.toFixed(1).replace(".", ",");
}
