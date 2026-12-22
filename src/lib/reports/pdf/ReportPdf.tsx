import React from "react";

import {
  Circle,
  Document,
  Line,
  Page,
  Polygon,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
// Inside <Svg>, react-pdf's Text takes SVG positioning (x/y/textAnchor);
// the alias just keeps the two usages visually distinct in this file.
import { Text as SvgText } from "@react-pdf/renderer";

import { type ReportBucketMeta } from "@/lib/anonymity/response-planning";
import { formatDateBRT, formatLongDateBRT } from "@/lib/dates";
import { SECTION_COMMENT_LABELS } from "@/lib/evaluations/section-comments";
import {
  type QuestionReport,
  type RadarAxis,
  type ReportData,
  type SectionReport,
} from "@/lib/reports/aggregate";
import {
  computeHighlights,
  convergenceSummary,
  type GapItem,
  type HighlightItem,
  type ReportHighlights,
} from "@/lib/reports/highlights";
import {
  classifyPerceptionGap,
  type PerceptionGapVerdict,
} from "@/lib/reports/perception-gap";
import {
  type ReportCycleMeta,
  type ReportFinalScore,
} from "@/lib/reports/query";
import {
  hasIdentifiedOwner,
  READING_GUIDE_TITLE,
  readingGuide,
} from "@/lib/reports/reading-guide";

/**
 * Sonar — the 360 report as a born-PDF document (decision 2026-06-10 v2:
 * a designed document, not a printed page). A4 portrait, white paper,
 * brand identity via the design-system tokens below (globals.css :root,
 * light theme) and Inter (pdf/fonts.ts).
 *
 * Structure — the development-first order of the screen (board request
 * 07/12/2026, item 8a; DevelopmentReport), behind a preface (board request
 * 14/12/2026):
 *   P1  cover — sonar mark + wordmark, report title, evaluatee, cycle.
 *   P2  preface — the evaluated period, the cycle's purpose and "Como ler
 *       este relatório" (shared copy, reading-guide.ts). Nothing on it
 *       comes from the answers: the reader gets the context before any
 *       number.
 *   P3  the low-reliability caveat and the highlights: strengths,
 *       opportunities, self vs group convergences and gaps (highlights.ts).
 *       Each list is one unbreakable block; with long questions the last
 *       ones move whole to a second page, and the pages below shift by one.
 *   P4  survey details (the composition) — evaluatee, cycle, periods,
 *       response deadline, closing date, scale (name + 5 labels), comments
 *       policy, final buckets. Bucket LABELS + COUNTS only, never evaluator
 *       names (model "a", docs/ANONYMITY.md §3.5).
 *   P5+ section means (radar; bars list when ≥9 sections; nothing under 3),
 *       then sections & questions as FLOWING text — no cards, so question
 *       blocks may split across pages (explicit requirement) — and, last
 *       and smaller, the final result (score cards + perception label).
 *
 * PRIVACY: renders only post-grouping data (same ReportView as the screen).
 */

// Design-system tokens, light theme (globals.css :root). react-pdf has no
// CSS variables — these are the same literal values the tokens resolve to.
const C = {
  sonar500: "#0e7490",
  sonar700: "#0a5468",
  sonar100: "#c5e4e9",
  sonar50: "#e6f4f6",
  text: "#171c24",
  text2: "#5a6573",
  text3: "#7a8593",
  border: "#e3e8ee",
  borderSubtle: "#eef2f6",
  shallow: "#f7f9fb",
  warning: "#c98a2b",
  white: "#ffffff",
};

const PAGE = {
  paddingTop: 64,
  paddingBottom: 56,
  paddingHorizontal: 56,
};

const styles = StyleSheet.create({
  page: {
    fontFamily: "Inter",
    fontSize: 10,
    color: C.text,
    backgroundColor: C.white,
    ...PAGE,
  },
  h2: { fontSize: 16, fontWeight: 600, color: C.text, marginBottom: 4 },
  accentBar: {
    width: 36,
    height: 3,
    backgroundColor: C.sonar500,
    borderRadius: 2,
    marginBottom: 16,
  },
});

export interface ReportPdfInput {
  evaluateeName: string;
  /** Frozen at activation (M0040); null when none. */
  evaluateeJobTitle: string | null;
  cycle: ReportCycleMeta;
  data: ReportData;
  finalScore: ReportFinalScore | null;
  buckets: ReportBucketMeta[];
  generatedAt: Date;
}

export function ReportPdf(input: ReportPdfInput) {
  const { data } = input;
  const hasSelf = data.sections.some((s) => s.self !== null);
  const highlights = computeHighlights(data);
  const hasHighlightsPage =
    data.lowReliability || highlights.strengths.length > 0;

  return (
    <Document
      title={`Sonar — Relatório 360 — ${input.cycle.name}`}
      author="Sonar"
      language="pt-BR"
    >
      <CoverPage input={input} />
      <Page size="A4" style={styles.page} wrap>
        <PageChrome input={input} />
        <Preface
          cycle={input.cycle}
          identifiedOwner={hasIdentifiedOwner(input.buckets)}
        />
      </Page>
      {hasHighlightsPage ? (
        <Page size="A4" style={styles.page} wrap>
          <PageChrome input={input} />
          <HighlightsSection
            highlights={highlights}
            lowReliability={data.lowReliability}
          />
        </Page>
      ) : null}
      <Page size="A4" style={styles.page}>
        <PageChrome input={input} />
        <DetailsSection input={input} hasSelf={hasSelf} />
      </Page>
      <Page size="A4" style={styles.page} wrap>
        <PageChrome input={input} />
        <SectionMeans data={data} hasSelf={hasSelf} />
        <SectionsFlow data={data} buckets={input.buckets} />
        <FinalResultSection finalScore={input.finalScore} />
      </Page>
    </Document>
  );
}

/* ─── shared chrome ─────────────────────────────────────────────────── */

/** Fixed header + footer for every content page (not the cover). */
function PageChrome({ input }: { input: ReportPdfInput }) {
  return (
    <>
      <View
        fixed
        style={{
          position: "absolute",
          top: 24,
          left: PAGE.paddingHorizontal,
          right: PAGE.paddingHorizontal,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottomWidth: 1,
          borderBottomColor: C.borderSubtle,
          paddingBottom: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <SonarRings size={14} />
          <Text
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: C.text,
              marginLeft: 6,
            }}
          >
            Sonar
          </Text>
        </View>
        <Text style={{ fontSize: 8, color: C.text3 }}>
          Relatório 360 · {input.evaluateeName} · {input.cycle.name}
        </Text>
      </View>

      <View
        fixed
        style={{
          position: "absolute",
          bottom: 24,
          left: PAGE.paddingHorizontal,
          right: PAGE.paddingHorizontal,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          borderTopWidth: 1,
          borderTopColor: C.borderSubtle,
          paddingTop: 8,
        }}
      >
        <Text style={{ fontSize: 8, color: C.text3 }}>
          Sonar — avaliação 360 com anonimato auditável
        </Text>
        <Text
          style={{ fontSize: 8, color: C.text3 }}
          render={({ pageNumber, totalPages }) =>
            `Página ${pageNumber} de ${totalPages}`
          }
        />
      </View>
    </>
  );
}

/** The brand mark: concentric sonar rings (TopbarBrand geometry). */
function SonarRings({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={13} stroke={C.sonar500} strokeWidth={1} opacity={0.25} fill="none" />
      <Circle cx={16} cy={16} r={9} stroke={C.sonar500} strokeWidth={1.25} opacity={0.5} fill="none" />
      <Circle cx={16} cy={16} r={5} stroke={C.sonar500} strokeWidth={1.5} opacity={0.85} fill="none" />
      <Circle cx={16} cy={16} r={2.2} fill={C.sonar500} />
    </Svg>
  );
}

/* ─── page 1: cover ─────────────────────────────────────────────────── */

function CoverPage({ input }: { input: ReportPdfInput }) {
  return (
    <Page size="A4" style={[styles.page, { justifyContent: "center" }]}>
      <View style={{ alignItems: "center" }}>
        <SonarRings size={110} />
        <Text
          style={{
            fontSize: 44,
            fontWeight: 800,
            letterSpacing: -1,
            color: C.text,
            marginTop: 20,
          }}
        >
          Sonar
        </Text>
        <Text style={{ fontSize: 11, color: C.text3, marginTop: 2 }}>
          Anonimato auditável
        </Text>

        <View
          style={{
            width: 48,
            height: 3,
            backgroundColor: C.sonar500,
            borderRadius: 2,
            marginTop: 36,
            marginBottom: 36,
          }}
        />

        <Text style={{ fontSize: 16, fontWeight: 600, color: C.sonar700 }}>
          Relatório de Avaliação 360
        </Text>
        <Text
          style={{
            fontSize: 22,
            fontWeight: 600,
            color: C.text,
            marginTop: 18,
          }}
        >
          {input.evaluateeName}
        </Text>
        {input.evaluateeJobTitle ? (
          <Text style={{ fontSize: 11, color: C.text2, marginTop: 4 }}>
            {input.evaluateeJobTitle}
          </Text>
        ) : null}
        <Text style={{ fontSize: 11, color: C.text2, marginTop: 6 }}>
          {input.cycle.name}
        </Text>
        <Text style={{ fontSize: 10, color: C.text3, marginTop: 2 }}>
          Período avaliado: {formatDate(input.cycle.evaluationPeriodStart)} –{" "}
          {formatDate(input.cycle.evaluationPeriodEnd)}
        </Text>
      </View>

      <View
        style={{
          position: "absolute",
          bottom: 40,
          left: 0,
          right: 0,
          alignItems: "center",
        }}
      >
        <Text style={{ fontSize: 8, color: C.text3 }}>
          Documento pessoal e confidencial · Gerado em{" "}
          {formatLongDate(input.generatedAt)}
        </Text>
      </View>
    </Page>
  );
}

/* ─── page 2: survey details ────────────────────────────────────────── */

function DetailsSection({
  input,
  hasSelf,
}: {
  input: ReportPdfInput;
  hasSelf: boolean;
}) {
  const { cycle, data, buckets } = input;
  const bucketsText =
    buckets.length > 0
      ? buckets.map((b) => `${b.label} (${b.count})`).join("  ·  ")
      : "—";

  return (
    <View>
      <Text style={styles.h2}>Detalhes da pesquisa</Text>
      <View style={styles.accentBar} />

      <DetailRow label="Avaliado(a)" value={input.evaluateeName} />
      {input.evaluateeJobTitle ? (
        <DetailRow label="Cargo" value={input.evaluateeJobTitle} />
      ) : null}
      <DetailRow label="Ciclo" value={cycle.name} />
      {cycle.description ? (
        <DetailRow label="Propósito" value={cycle.description} />
      ) : null}
      <DetailRow
        label="Período avaliado"
        value={`${formatDate(cycle.evaluationPeriodStart)} – ${formatDate(cycle.evaluationPeriodEnd)}`}
      />
      <DetailRow
        label="Janela de resposta"
        value={`${formatDate(cycle.responseWindowStart)} – ${formatDate(cycle.responseWindowEnd)}`}
      />
      {cycle.closedAt ? (
        <DetailRow label="Encerrado em" value={formatDate(cycle.closedAt)} />
      ) : null}
      <DetailRow
        label="Escala de resposta"
        value={
          cycle.scaleName && cycle.scaleLabels
            ? `${cycle.scaleName} - ${cycle.scaleLabels
                .map((l, i) => `${i + 1} ${l}`)
                .join(" · ")}`
            : "—"
        }
      />
      <DetailRow
        label="Comentários por pergunta"
        value={cycle.commentsRequired ? "Obrigatórios" : "Opcionais"}
      />
      {cycle.sectionComments !== "off" ? (
        <DetailRow
          label="Comentário por seção"
          value={SECTION_COMMENT_LABELS[cycle.sectionComments]}
        />
      ) : null}
      <DetailRow
        label="Avaliadores"
        value={`${data.raterCount} ${
          data.raterCount === 1 ? "avaliador" : "avaliadores"
        }, além da autoavaliação`}
      />
      <DetailRow label="Grupos de avaliadores" value={bucketsText} />
      <DetailRow
        label="Autoavaliação"
        value={hasSelf ? "Realizada" : "Não realizada"}
      />

      <View style={{ marginTop: 28 }}>
        <Text style={{ fontSize: 9, color: C.text3, lineHeight: 1.6 }}>
          Sobre o anonimato: as respostas são agregadas por grupos de
          avaliadores. Um grupo só aparece separado com 3 respondentes ou
          mais; grupos menores são combinados com vizinhos na hierarquia, e
          com poucas respostas todas aparecem juntas como “Geral”. Este
          documento mostra a composição dos grupos (categorias e
          quantidades), nunca quem respondeu. Saiba mais em docs/ANONYMITY.md
          no repositório público do Sonar.
        </Text>
      </View>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        paddingVertical: 7,
        borderBottomWidth: 1,
        borderBottomColor: C.borderSubtle,
      }}
    >
      <Text style={{ width: "34%", fontSize: 9, color: C.text3 }}>{label}</Text>
      <Text style={{ width: "66%", fontSize: 10, color: C.text, lineHeight: 1.4 }}>
        {value}
      </Text>
    </View>
  );
}

/* ─── page 2: preface ───────────────────────────────────────────────── */

/**
 * What the reader needs before any number (board request 14/12/2026): the
 * period the answers are about, what the cycle is for, and how to read the
 * report. Nothing here comes from the answers. A cycle started before the
 * purpose became required may have none; the block is then left out.
 */
function Preface({
  cycle,
  identifiedOwner,
}: {
  cycle: ReportCycleMeta;
  /** The report has the identified feedback-owner bucket (older cycles). */
  identifiedOwner: boolean;
}) {
  const purpose = cycle.description?.trim() || null;
  return (
    <View>
      <Text style={styles.h2}>Prefácio</Text>
      <View style={styles.accentBar} />

      <PrefaceLabel text="Período avaliado" />
      <Text style={{ fontSize: 18, fontWeight: 600, color: C.text }}>
        {formatDate(cycle.evaluationPeriodStart)} a{" "}
        {formatDate(cycle.evaluationPeriodEnd)}
      </Text>
      <Text style={{ fontSize: 9.5, color: C.text2, lineHeight: 1.55, marginTop: 4 }}>
        Tudo o que este relatório traz diz respeito a esse período.
      </Text>

      {purpose ? (
        <View style={{ marginTop: 22 }}>
          <PrefaceLabel text="Propósito desta avaliação" />
          <Text style={{ fontSize: 13, fontWeight: 600, color: C.text, lineHeight: 1.45 }}>
            {purpose}
          </Text>
        </View>
      ) : null}

      <View style={{ marginTop: 30 }}>
        <Text style={styles.h2}>{READING_GUIDE_TITLE}</Text>
        <View style={styles.accentBar} />
        {readingGuide({ identifiedOwner }).map((item) => (
          <Text
            key={item.title}
            style={{ fontSize: 9.5, color: C.text2, lineHeight: 1.55, marginBottom: 7 }}
          >
            <Text style={{ fontWeight: 600, color: C.text }}>{item.title}. </Text>
            {item.text}
          </Text>
        ))}
      </View>
    </View>
  );
}

function PrefaceLabel({ text }: { text: string }) {
  return (
    <Text
      style={{
        fontSize: 8,
        color: C.text3,
        textTransform: "uppercase",
        letterSpacing: 0.6,
        marginBottom: 5,
      }}
    >
      {text}
    </Text>
  );
}

/* ─── page 3: caveat + highlights ───────────────────────────────────── */

function HighlightsSection({
  highlights,
  lowReliability,
}: {
  highlights: ReportHighlights;
  lowReliability: boolean;
}) {
  return (
    <View>
      {lowReliability && (
        <View
          style={{
            marginBottom: 22,
            paddingLeft: 10,
            borderLeftWidth: 2,
            borderLeftColor: C.warning,
          }}
        >
          <Text style={{ fontSize: 9, color: C.text2, lineHeight: 1.5 }}>
            <Text style={{ fontWeight: 600, color: C.text }}>
              Resultado baseado em poucos respondentes.{" "}
            </Text>
            Este relatório reúne menos de 4 avaliadores (além da
            autoavaliação). Leia os números como indicativos, não como uma
            medida precisa — com poucos respondentes, uma única opinião pesa
            muito na média.
          </Text>
        </View>
      )}

      {highlights.strengths.length > 0 && (
        <View>
          <Text style={styles.h2}>Destaques</Text>
          <View style={styles.accentBar} />
          <HighlightBlock
            title="Pontos fortes"
            hint="Onde os avaliadores veem mais força (média de 1 a 5)."
            items={highlights.strengths}
          />
          <HighlightBlock
            title="Oportunidades"
            hint="Onde as médias ficaram mais baixas: bons pontos para conversar e desenvolver."
            items={highlights.opportunities}
            empty="Nenhuma pergunta ficou abaixo das demais."
          />
          {highlights.comparableCount > 0 && (
            <ConvergenceBlock highlights={highlights} />
          )}
          {highlights.hasSelf && <GapBlock items={highlights.gaps} />}
        </View>
      )}
    </View>
  );
}

function HighlightHeader({ title, hint }: { title: string; hint: string }) {
  return (
    <View style={{ marginBottom: 6 }}>
      <Text style={{ fontSize: 11, fontWeight: 600, color: C.text }}>{title}</Text>
      <Text style={{ fontSize: 8.5, color: C.text3, marginTop: 2 }}>{hint}</Text>
    </View>
  );
}

function HighlightRow({
  item,
  value,
}: {
  item: HighlightItem;
  value: string;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        paddingVertical: 5,
        borderBottomWidth: 1,
        borderBottomColor: C.borderSubtle,
      }}
    >
      <View style={{ width: "74%" }}>
        <Text style={{ fontSize: 9.5, color: C.text, lineHeight: 1.4 }}>
          {item.questionText}
        </Text>
        <Text style={{ fontSize: 8, color: C.text3, marginTop: 1 }}>
          {item.sectionName}
        </Text>
      </View>
      <Text
        style={{
          width: "24%",
          fontSize: 9.5,
          fontWeight: 600,
          color: C.text,
          textAlign: "right",
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function HighlightBlock({
  title,
  hint,
  items,
  empty,
}: {
  title: string;
  hint: string;
  items: HighlightItem[];
  empty?: string;
}) {
  return (
    <View wrap={false} style={{ marginBottom: 16 }}>
      <HighlightHeader title={title} hint={hint} />
      {items.length === 0 ? (
        <Text style={{ fontSize: 9.5, color: C.text2 }}>{empty}</Text>
      ) : (
        items.map((item) => (
          <HighlightRow key={item.questionId} item={item} value={formatMean(item.mean)} />
        ))
      )}
    </View>
  );
}

/** Same list and same count sentence as the screen (highlights.ts). */
function ConvergenceBlock({ highlights }: { highlights: ReportHighlights }) {
  const { convergences, convergenceCount } = highlights;
  const summary = convergenceSummary(highlights, "a autoavaliação");
  const hint =
    convergenceCount > convergences.length
      ? `${summary} Abaixo, as ${convergences.length} mais próximas.`
      : summary;
  return (
    <View wrap={false} style={{ marginBottom: 16 }}>
      <HighlightHeader title="Sua visão e a do grupo: convergências" hint={hint} />
      {convergences.map((item) => (
        <HighlightRow
          key={item.questionId}
          item={item}
          value={`Você ${formatMean(item.self)} · Aval. ${formatMean(item.mean)}`}
        />
      ))}
    </View>
  );
}

function GapBlock({ items }: { items: GapItem[] }) {
  return (
    <View wrap={false} style={{ marginBottom: 16 }}>
      <HighlightHeader
        title="Sua visão e a do grupo: divergências"
        hint="As perguntas em que a autoavaliação mais se afastou da média dos avaliadores (mais de meio ponto)."
      />
      {items.length === 0 ? (
        <Text style={{ fontSize: 9.5, color: C.text2 }}>
          Em todas as perguntas, a autoavaliação ficou a até meio ponto da
          média dos avaliadores.
        </Text>
      ) : (
        items.map((item) => (
          <HighlightRow
            key={item.questionId}
            item={item}
            value={`Você ${formatMean(item.self)} · Aval. ${formatMean(item.mean)}`}
          />
        ))
      )}
    </View>
  );
}

/* ─── page 4: section means (radar or bars) ─────────────────────────── */

function SectionMeans({ data, hasSelf }: { data: ReportData; hasSelf: boolean }) {
  const sectionCount = data.radar.length;
  if (sectionCount < 3) return null;
  return (
    <View wrap={false} style={{ marginBottom: 24 }}>
      <Text style={styles.h2}>Médias por seção</Text>
      <View style={styles.accentBar} />
      {sectionCount <= 8 ? (
        <View style={{ alignItems: "center" }}>
          <RadarChart axes={data.radar} />
          <RadarLegend hasSelf={hasSelf} />
        </View>
      ) : (
        <View>
          {data.radar.map((axis) => (
            <SectionMeanBar key={axis.sectionId} axis={axis} />
          ))}
          <RadarLegend hasSelf={hasSelf} />
        </View>
      )}
    </View>
  );
}

/* ─── end of the flow: final result (smaller, item 8a) ──────────────── */

const PERCEPTION_COPY: Record<Exclude<PerceptionGapVerdict, "no-self">, string> = {
  "over-rater":
    "Sua autoavaliação ficou acima da percepção dos seus avaliadores. Isso é comum e costuma refletir autoconfiança e padrões altos sobre o próprio papel. O convite é a curiosidade: os pontos onde o grupo enxerga diferente de você são os melhores lugares para perguntar “o que eu não estou vendo?”.",
  "under-rater":
    "Seus avaliadores te enxergam melhor do que você se enxerga. Isso costuma vir junto de autocrítica e padrões pessoais exigentes — qualidades valiosas. O convite é reconhecer as forças que o grupo já reconhece em você.",
  aligned:
    "Sua autopercepção está próxima da percepção dos seus avaliadores — um sinal de autoconsciência. Use o detalhamento por seção para encontrar os pontos específicos onde ainda há diferença.",
};

function FinalResultSection({
  finalScore,
}: {
  finalScore: ReportFinalScore | null;
}) {
  if (finalScore?.evaluators == null) return null;
  const gap = classifyPerceptionGap(finalScore);
  const showSelfCard =
    finalScore.self !== null && gap !== null && gap.verdict !== "no-self";

  return (
    <View wrap={false} style={{ marginTop: 28 }}>
      <Text style={styles.h2}>Resultado geral</Text>
      <View style={styles.accentBar} />
      <Text style={{ fontSize: 9, color: C.text2, lineHeight: 1.5, marginBottom: 10 }}>
        A nota final resume as médias numa escala de 0 a 100, com o peso de cada
        seção. A autoavaliação fica de fora dela.
      </Text>
      <View style={{ flexDirection: "row", marginBottom: 12 }}>
        <ScoreCard
          label="Nota final"
          value={finalScore.evaluators}
          emphasis
          wide={!showSelfCard}
        />
        {showSelfCard && finalScore.self !== null && (
          <ScoreCard label="Autoavaliação" value={finalScore.self} />
        )}
      </View>
      {gap && gap.verdict !== "no-self" && (
        <Text style={{ fontSize: 9.5, color: C.text2, lineHeight: 1.6 }}>
          {PERCEPTION_COPY[gap.verdict]}
        </Text>
      )}
    </View>
  );
}

function ScoreCard({
  label,
  value,
  emphasis = false,
  wide = false,
}: {
  label: string;
  value: number;
  emphasis?: boolean;
  wide?: boolean;
}) {
  return (
    <View
      style={{
        width: wide ? "100%" : emphasis ? "58%" : "38%",
        marginRight: emphasis && !wide ? "4%" : 0,
        borderWidth: 1,
        borderColor: emphasis ? C.sonar100 : C.border,
        backgroundColor: emphasis ? C.sonar50 : C.white,
        borderRadius: 10,
        paddingVertical: 10,
        paddingHorizontal: 14,
      }}
    >
      <Text
        style={{
          fontSize: 8,
          fontWeight: 600,
          color: C.text2,
          textTransform: "uppercase",
          letterSpacing: 0.6,
        }}
      >
        {label}
      </Text>
      <View
        style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 6 }}
      >
        <Text
          style={{
            fontSize: emphasis ? 24 : 18,
            fontWeight: 800,
            color: emphasis ? C.sonar700 : C.text,
            letterSpacing: -0.8,
          }}
        >
          {formatMean(value)}
        </Text>
        <Text
          style={{
            fontSize: 11,
            color: C.text3,
            marginLeft: 4,
            marginBottom: emphasis ? 3 : 2,
          }}
        >
          / 100
        </Text>
      </View>
    </View>
  );
}

/* ─── radar (SVG primitives) ────────────────────────────────────────── */

const RADAR = { width: 460, height: 320, cx: 230, cy: 160, radius: 105 };
const MAX_SCORE = 5;

function radarPoint(value: number, index: number, count: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  const r = (value / MAX_SCORE) * RADAR.radius;
  return [RADAR.cx + r * Math.cos(angle), RADAR.cy + r * Math.sin(angle)];
}

function radarPolygon(values: number[], count: number): string {
  return values.map((v, i) => radarPoint(v, i, count).join(",")).join(" ");
}

/** Greedy word-wrap (mirrors Radar.tsx) so long section names stack. */
function wrapLabel(name: string, maxChars = 16): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of name.split(" ")) {
    if (current && current.length + 1 + word.length > maxChars) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function RadarChart({ axes }: { axes: RadarAxis[] }) {
  const n = axes.length;
  const hasOverall = axes.every((a) => a.overall !== null);
  const hasSelf = axes.every((a) => a.self !== null);

  return (
    <Svg
      width={RADAR.width * 0.85}
      height={RADAR.height * 0.85}
      viewBox={`0 0 ${RADAR.width} ${RADAR.height}`}
    >
      {Array.from({ length: MAX_SCORE }, (_, k) => k + 1).map((level) => (
        <Polygon
          key={level}
          points={radarPolygon(axes.map(() => level), n)}
          fill="none"
          stroke={C.borderSubtle}
          strokeWidth={1}
        />
      ))}

      {axes.map((axis, i) => {
        const [ex, ey] = radarPoint(MAX_SCORE, i, n);
        const [lx, ly] = radarPoint(MAX_SCORE * 1.14, i, n);
        const cos = Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n);
        const anchor: "start" | "end" | "middle" =
          cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
        const lines = wrapLabel(axis.name);
        const firstLineY = ly - ((lines.length - 1) * 11) / 2;
        return (
          <React.Fragment key={axis.sectionId}>
            <Line
              x1={RADAR.cx}
              y1={RADAR.cy}
              x2={ex}
              y2={ey}
              stroke={C.borderSubtle}
              strokeWidth={1}
            />
            {lines.map((line, lineIndex) => (
              <SvgText
                key={lineIndex}
                x={lx}
                y={firstLineY + lineIndex * 11 + 3}
                textAnchor={anchor}
                style={{ fontSize: 10, fontFamily: "Inter" }}
                fill={C.text2}
              >
                {line}
              </SvgText>
            ))}
          </React.Fragment>
        );
      })}

      {hasOverall && (
        <Polygon
          points={radarPolygon(axes.map((a) => a.overall as number), n)}
          fill={C.sonar500}
          fillOpacity={0.16}
          stroke={C.sonar500}
          strokeWidth={2}
        />
      )}
      {hasSelf && (
        <Polygon
          points={radarPolygon(axes.map((a) => a.self as number), n)}
          fill="none"
          stroke={C.text2}
          strokeWidth={1.5}
          strokeDasharray="5 4"
        />
      )}
    </Svg>
  );
}

function RadarLegend({ hasSelf }: { hasSelf: boolean }) {
  return (
    <View style={{ flexDirection: "row", marginTop: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginRight: 18 }}>
        <View
          style={{
            width: 9,
            height: 9,
            backgroundColor: C.sonar500,
            borderRadius: 2,
            marginRight: 5,
          }}
        />
        <Text style={{ fontSize: 9, color: C.text2 }}>Avaliadores</Text>
      </View>
      {hasSelf && (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View
            style={{
              width: 14,
              borderBottomWidth: 1.5,
              borderBottomColor: C.text2,
              borderStyle: "dashed",
              marginRight: 5,
            }}
          />
          <Text style={{ fontSize: 9, color: C.text2 }}>Você</Text>
        </View>
      )}
    </View>
  );
}

/** ≥9 sections: one mean bar per section instead of an unreadable radar. */
function SectionMeanBar({ axis }: { axis: RadarAxis }) {
  return (
    <View style={{ marginBottom: 10 }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          marginBottom: 3,
        }}
      >
        <Text style={{ fontSize: 9.5, color: C.text }}>{axis.name}</Text>
        <Text style={{ fontSize: 8.5, color: C.text2 }}>
          Avaliadores {formatMean1(axis.overall)}
          {axis.self !== null ? `  ·  Você ${formatMean1(axis.self)}` : ""}
        </Text>
      </View>
      <ScoreTrack overall={axis.overall} self={axis.self} />
    </View>
  );
}

/* ─── pages 4+: flowing sections & questions ────────────────────────── */

function SectionsFlow({
  data,
  buckets,
}: {
  data: ReportData;
  buckets: ReportBucketMeta[];
}) {
  const questionsBySection = new Map<string, QuestionReport[]>();
  for (const q of data.questions) {
    const list = questionsBySection.get(q.sectionId) ?? [];
    list.push(q);
    questionsBySection.set(q.sectionId, list);
  }

  const hasSelf = data.sections.some((s) => s.self !== null);

  return (
    <View>
      <Text style={styles.h2}>Detalhamento por seção</Text>
      <View style={styles.accentBar} />

      <TrackLegend hasSelf={hasSelf} />

      {data.sections.map((section, index) => (
        <SectionBlock
          key={section.sectionId}
          section={section}
          questions={questionsBySection.get(section.sectionId) ?? []}
          showBucketLine={buckets.length > 1}
          first={index === 0}
        />
      ))}
    </View>
  );
}

function SectionBlock({
  section,
  questions,
  showBucketLine,
  first,
}: {
  section: SectionReport;
  questions: QuestionReport[];
  showBucketLine: boolean;
  first: boolean;
}) {
  return (
    <View style={{ marginTop: first ? 0 : 22 }}>
      {/* Header kept with at least some following content (no orphan
          headers at a page bottom); the questions themselves flow free. */}
      <View minPresenceAhead={90}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-end",
            borderBottomWidth: 2,
            borderBottomColor: C.sonar100,
            paddingBottom: 5,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
            {section.name}
          </Text>
          <Text style={{ fontSize: 9, color: C.text2 }}>
            Avaliadores{" "}
            <Text style={{ fontWeight: 600, color: C.text }}>
              {formatMean1(section.overall?.mean ?? null)}
            </Text>
            {section.self !== null ? (
              <>
                {"   ·   Você "}
                <Text style={{ fontWeight: 600, color: C.text }}>
                  {formatMean1(section.self)}
                </Text>
              </>
            ) : null}
          </Text>
        </View>
        {showBucketLine && section.buckets.length > 0 && (
          <Text style={{ fontSize: 8.5, color: C.text3, marginTop: 4 }}>
            {section.buckets
              .map((b) => `${b.label} ${formatMean1(b.mean)}`)
              .join("   ·   ")}
          </Text>
        )}
      </View>

      {questions.map((question) => (
        <QuestionBlock key={question.questionId} question={question} />
      ))}

      <SectionCommentsBlock section={section} />
    </View>
  );
}

function QuestionBlock({ question }: { question: QuestionReport }) {
  return (
    <View style={{ marginTop: 14 }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "flex-end",
        }}
      >
        <Text
          style={{
            fontSize: 10,
            color: C.text,
            lineHeight: 1.45,
            width: "68%",
          }}
        >
          {question.text}
          {question.description ? (
            // "Como interpretar" (M0039): no collapsing on paper, so it
            // follows the question in smaller, lighter type.
            <Text style={{ fontSize: 8.5, color: C.text3 }}>
              {"\n"}Como interpretar: {question.description}
            </Text>
          ) : null}
        </Text>
        <Text style={{ fontSize: 8.5, color: C.text2 }}>
          Avaliadores{" "}
          <Text style={{ fontWeight: 600, color: C.text }}>
            {formatMean1(question.overall?.mean ?? null)}
          </Text>
          {question.self !== null ? (
            <>
              {"  ·  Você "}
              <Text style={{ fontWeight: 600, color: C.text }}>
                {formatMean1(question.self)}
              </Text>
            </>
          ) : null}
        </Text>
      </View>
      <View style={{ marginTop: 5 }}>
        <ScoreTrack
          overall={question.overall?.mean ?? null}
          self={question.self}
        />
      </View>

      <CommentQuotes
        selfComment={question.selfComment}
        ownerComment={question.ownerComment}
        comments={question.comments}
      />
    </View>
  );
}

/**
 * What the respondents wrote at the end of the section, about the section
 * as a whole (M0046), after its questions. Nothing is drawn when there are
 * none (cycles without the field).
 */
function SectionCommentsBlock({ section }: { section: SectionReport }) {
  const hasAny =
    section.selfComment !== null ||
    section.ownerComment !== null ||
    section.comments.length > 0;
  if (!hasAny) return null;
  return (
    <View style={{ marginTop: 16 }}>
      <Text style={{ fontSize: 10, fontWeight: 600, color: C.text }}>
        Comentários sobre a seção
      </Text>
      <CommentQuotes
        selfComment={section.selfComment}
        ownerComment={section.ownerComment}
        comments={section.comments}
      />
    </View>
  );
}

/**
 * The comments of a question or of a section, in one order and one style:
 * the self-assessment's (identified: the evaluatee wrote it; only for
 * readers allowed to see it, M0038), the identified feedback owner's (M0043,
 * cycles started before 14/12/2026), then the anonymous ones, without
 * attribution.
 */
function CommentQuotes({
  selfComment,
  ownerComment,
  comments,
}: {
  selfComment: string | null;
  ownerComment: { label: string; text: string } | null;
  comments: { text: string }[];
}) {
  return (
    <>
      {selfComment !== null ? (
        <Quote label="Autoavaliação" text={selfComment} ruleColor={C.text} />
      ) : null}
      {ownerComment ? (
        <Quote
          label={ownerComment.label}
          text={ownerComment.text}
          ruleColor={C.sonar500}
        />
      ) : null}
      {comments.map((comment, index) => (
        <Quote key={index} text={comment.text} ruleColor={C.border} />
      ))}
    </>
  );
}

/** One quoted comment. An identified one carries its label and a darker
 *  rule; an anonymous one has neither. */
function Quote({
  text,
  label,
  ruleColor,
}: {
  text: string;
  label?: string;
  ruleColor: string;
}) {
  return (
    <View
      style={{
        marginTop: 6,
        marginLeft: 2,
        paddingLeft: 8,
        borderLeftWidth: 2,
        borderLeftColor: ruleColor,
      }}
    >
      {label ? (
        <Text style={{ fontSize: 8, color: C.text3 }}>{label}</Text>
      ) : null}
      <Text style={{ fontSize: 9, color: C.text2, lineHeight: 1.5 }}>
        “{text}”
      </Text>
    </View>
  );
}

/** Legend for the question tracks (asked 2026-06-10): what the sonar bar
 *  and the dark tick mean, shown once under the section-detail title. */
function TrackLegend({ hasSelf }: { hasSelf: boolean }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginTop: -6,
        marginBottom: 4,
      }}
    >
      <View
        style={{
          width: 16,
          height: 4,
          backgroundColor: C.sonar500,
          borderRadius: 2,
          marginRight: 5,
        }}
      />
      <Text style={{ fontSize: 8.5, color: C.text2, marginRight: 16 }}>
        Média dos avaliadores
      </Text>
      {hasSelf && (
        <>
          <View
            style={{
              width: 1.5,
              height: 8,
              backgroundColor: C.text,
              marginRight: 5,
            }}
          />
          <Text style={{ fontSize: 8.5, color: C.text2 }}>
            Sua autoavaliação
          </Text>
        </>
      )}
    </View>
  );
}

/** A 1→5 track: shallow rail, sonar fill for the evaluators' mean, and a
 *  dark tick for the self score — the flowing-report stand-in for the
 *  screen's gauge (no cards by explicit requirement). */
function ScoreTrack({
  overall,
  self,
}: {
  overall: number | null;
  self: number | null;
}) {
  const pct = (value: number) =>
    Math.max(0, Math.min(100, ((value - 1) / (MAX_SCORE - 1)) * 100));
  return (
    <View
      style={{
        height: 4,
        backgroundColor: C.borderSubtle,
        borderRadius: 2,
        position: "relative",
      }}
    >
      {overall !== null && (
        <View
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: `${pct(overall)}%`,
            backgroundColor: C.sonar500,
            borderRadius: 2,
          }}
        />
      )}
      {self !== null && (
        <View
          style={{
            position: "absolute",
            left: `${pct(self)}%`,
            top: -2,
            width: 1.5,
            height: 8,
            backgroundColor: C.text,
          }}
        />
      )}
    </View>
  );
}

/* ─── formatting ────────────────────────────────────────────────────── */

/** 0–100 score, one decimal, pt-BR comma. */
function formatMean(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

/** 1–5 mean (nullable), one decimal, pt-BR comma. */
function formatMean1(value: number | null): string {
  if (value === null) return "—";
  return value.toFixed(1).replace(".", ",");
}

function formatDate(date: Date): string {
  return formatDateBRT(new Date(date));
}

function formatLongDate(date: Date): string {
  return formatLongDateBRT(new Date(date));
}
