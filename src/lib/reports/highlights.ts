/**
 * Sonar — report highlights (PURE). Board request 07/12/2026, item 8a:
 * the report opens on development, not on a grade.
 *
 * Four short lists, all read from the report the person already sees
 * (`ReportData`, post-grouping), so they expose nothing new:
 *   - strengths: the questions with the highest evaluators' mean;
 *   - opportunities: the questions with the lowest mean;
 *   - convergences: the questions where the self-assessment sits closest to
 *     the evaluators' mean (board request 21/12/2026, item 4);
 *   - gaps: the questions where the self-assessment sits furthest from the
 *     evaluators' mean.
 *
 * The evaluators' mean is the overall one (every non-self rater, the
 * feedback owner included, as in the final score). The bucket filter of the
 * screen does not touch the highlights.
 *
 * Rules, kept small so a reader can check them by hand:
 *   - up to 3 items per list; with fewer than 6 answered questions the
 *     strengths take the upper half and the opportunities the rest, so the
 *     same question never shows in both;
 *   - an opportunity must sit strictly below every strength (if every
 *     question has the same mean there is nothing to single out);
 *   - a gap counts only past half a point on the 1–5 scale, the same
 *     10-point threshold of the headline label (PERCEPTION_GAP_THRESHOLD,
 *     0–100 = mean / 5 × 100);
 *   - a convergence is the exact complement: up to half a point, the same
 *     comparison with the sign flipped, so no question is in both lists and
 *     every question with a self score is in one of them;
 *   - with few evaluators many questions tie at the same distance, so the
 *     convergences carry the count ("N of M questions") next to the 3 closest;
 *   - ties keep the report order (section, then question position).
 */

import { type ReportData } from "@/lib/reports/aggregate";
import { PERCEPTION_GAP_THRESHOLD } from "@/lib/reports/perception-gap";

export const HIGHLIGHT_COUNT = 3;
const MAX_SCORE = 5;
/** Half a point on the 1–5 scale: the headline's 10 points on 0–100. */
export const QUESTION_GAP_THRESHOLD = (PERCEPTION_GAP_THRESHOLD / 100) * MAX_SCORE;

export interface HighlightItem {
  questionId: string;
  questionText: string;
  sectionName: string;
  /** Evaluators' mean, 1–5. */
  mean: number;
}

export interface GapItem extends HighlightItem {
  /** The self-assessment score for the question, 1–5. */
  self: number;
  /** self − mean: positive when the person rated themselves higher. */
  gap: number;
}

export interface ReportHighlights {
  strengths: HighlightItem[];
  opportunities: HighlightItem[];
  /** The closest self vs evaluators questions, nearest first. */
  convergences: GapItem[];
  /** How many questions converge; `convergences` lists at most 3 of them. */
  convergenceCount: number;
  /** Questions with both a self score and an evaluators' mean. */
  comparableCount: number;
  gaps: GapItem[];
  /** Whether there is any self-assessment to compare against. */
  hasSelf: boolean;
}

/**
 * The sentence that counts the convergences. One text for the screen and the
 * PDF, which only name the self-assessment differently ("a sua autoavaliação"
 * for the person, "a autoavaliação" on paper).
 */
export function convergenceSummary(
  highlights: Pick<ReportHighlights, "convergenceCount" | "comparableCount">,
  selfAssessmentLabel: string,
): string {
  const { convergenceCount, comparableCount } = highlights;
  const reach = `${selfAssessmentLabel} ficou a até meio ponto da média dos avaliadores.`;
  if (convergenceCount === 0) return `Em nenhuma pergunta ${reach}`;
  const noun = comparableCount === 1 ? "pergunta" : "perguntas";
  return `Em ${convergenceCount} de ${comparableCount} ${noun}, ${reach}`;
}

export function computeHighlights(data: ReportData): ReportHighlights {
  const sectionNames = new Map(data.sections.map((s) => [s.sectionId, s.name]));
  const answered = data.questions.flatMap((q) =>
    q.overall === null
      ? []
      : [
          {
            item: {
              questionId: q.questionId,
              questionText: q.text,
              sectionName: sectionNames.get(q.sectionId) ?? "",
              mean: q.overall.mean,
            },
            self: q.self,
          },
        ],
  );

  const strengthCount = Math.min(HIGHLIGHT_COUNT, Math.ceil(answered.length / 2));
  const strengths = [...answered]
    .sort((a, b) => b.item.mean - a.item.mean)
    .slice(0, strengthCount)
    .map((entry) => entry.item);

  const strengthIds = new Set(strengths.map((s) => s.questionId));
  const lowestStrength = Math.min(...strengths.map((s) => s.mean));
  const opportunities = [...answered]
    .filter((entry) => !strengthIds.has(entry.item.questionId))
    .filter((entry) => entry.item.mean < lowestStrength)
    .sort((a, b) => a.item.mean - b.item.mean)
    .slice(0, HIGHLIGHT_COUNT)
    .map((entry) => entry.item);

  const comparable: GapItem[] = answered.flatMap(({ item, self }) =>
    self === null ? [] : [{ ...item, self, gap: self - item.mean }],
  );
  const isGap = (item: GapItem) => Math.abs(item.gap) > QUESTION_GAP_THRESHOLD;

  const gaps = comparable
    .filter(isGap)
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
    .slice(0, HIGHLIGHT_COUNT);

  const converging = comparable.filter((item) => !isGap(item));
  const convergences = [...converging]
    .sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))
    .slice(0, HIGHLIGHT_COUNT);

  return {
    strengths,
    opportunities,
    convergences,
    convergenceCount: converging.length,
    comparableCount: comparable.length,
    gaps,
    hasSelf: data.questions.some((q) => q.self !== null),
  };
}
