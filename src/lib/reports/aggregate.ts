/**
 * Sonar — report aggregation (PURE). PRIVACY-RELEVANT (docs/ANONYMITY.md §3.5,
 * docs/PRODUCT.md §"Meu relatório").
 *
 * Turns one evaluatee's already-shuffled, already-grouped responses into the
 * numbers the report screen renders: per-section means, per-question means,
 * the radar series, and the self-vs-others contrast. Pure: no
 * I/O, no randomness, no Date — fully unit-testable. The DB/query layer (the
 * NEXT slice) feeds it; this module never touches Drizzle.
 *
 * ONLY WHAT IS SHOWN LEAVES THIS MODULE (M0045 review, 14/12/2026). The
 * result goes whole to the browser (the report explorer is a client
 * component), so a field nobody renders is still a field the reader can
 * open. Until 14/12/2026 each question carried the count of answers per
 * score, which no screen drew: with it, a reader who knows their own answer
 * could read off the exact scores of the others instead of their mean. It
 * was removed; a number enters ReportData only together with the screen
 * that shows it.
 *
 * Three privacy invariants live here, not by accident:
 *
 *   1. SELF STAYS OUT OF THE OVERALL (decision 2026-06-09, PRODUCT.md). Every
 *      "overall"/"média geral" number is computed over NON-self responses
 *      only. The self-assessment is surfaced as its OWN series (the contrast
 *      that makes a 360 actionable — Atwater & Yammarino 1998), never blended
 *      into the headline. A response is "self" iff its evaluatorRole slug is
 *      exactly "self".
 *
 *   2. GROUPING IS ALREADY BAKED IN. `responses.evaluator_role` is the
 *      POST-grouping slug the shuffle worker wrote (the receiver's slug, or
 *      the synthetic "general", or "self" — see response-planning.ts). This
 *      function does NOT re-run the §3.5 grouping; it groups by the stored
 *      slug. The human-readable composition label ("Líderes + Gestores") is
 *      reconstructed upstream (query layer recomputes simulateGrouping) and
 *      handed in via `buckets`. A slug with no matching bucket meta falls back
 *      to showing the raw slug — it is never silently dropped from the
 *      overall, so a labelling gap can never hide a response from the mean.
 *
 *   4. THE IDENTIFIED FEEDBACK-OWNER EVALUATION (M0043, ANONYMITY.md §3.16;
 *      cycles started before M0045, where the owner became one more
 *      anonymous evaluator). Those
 *      answers (slug "feedback_owner") are a non-self bucket of their own:
 *      they count in the evaluators' means and distribution, like the
 *      final score, and their bucket label carries their name. Their
 *      comment is surfaced as `ownerComment`, labeled, never mixed into
 *      the anonymous `comments`.
 *
 *   3. SELF COMMENTS ONLY WHEN THE READER MAY SEE THEM (M0038, ANONYMITY.md
 *      §3.14). The self comment is surfaced as `selfComment`, apart from the
 *      anonymous comments, and only when the caller passes
 *      `includeSelfComments` (decided by selfCommentsVisible in
 *      self-comment-access.ts). Otherwise it stays null.
 *
 * Respondent counts vs response counts: `count` fields here are RESPONSE
 * counts (how many scores fed a mean). The number of distinct ANONYMOUS
 * respondents cannot come from `responses` — it carries no evaluator_id by
 * design — so the caller passes `nonSelfRespondentCount` (from completed
 * assignments, persisted at close).
 *
 * The reliability flag counts every rater whose scores feed the means
 * (`raterCount`): those anonymous respondents PLUS the feedback owner's
 * identified evaluation, when there is one (it counts in the means since
 * the 07/12/2026 decision, final-score.ts). The owner is one person and
 * their answers carry their own slug, so their presence is read from
 * `responses`. The anonymity quorum is a different question and keeps
 * counting anonymous respondents only (status.ts). See docs/LIMITS.md §2.
 */

import {
  FEEDBACK_OWNER_SLUG,
  SELF_SLUG,
} from "@/lib/anonymity/structural-roles";

import { isLowReliability } from "./status";

export interface ReportSection {
  id: string;
  name: string;
  /** Display order (ascending). */
  position: number;
}

export interface ReportQuestion {
  id: string;
  sectionId: string;
  text: string;
  /** "Como interpretar esta pergunta", from the cycle's snapshot (M0039). */
  description: string | null;
  /** Display order within the section (ascending). */
  position: number;
}

/** One stored response. `evaluatorRole` is the POST-grouping slug. */
export interface AggregationResponse {
  snapshotQuestionId: string;
  evaluatorRole: string;
  score: number;
  comment: string | null;
}

/** Display metadata for ONE non-self bucket (post-grouping slug → label +
 *  order). Built by the caller from simulateGrouping so pooled buckets carry
 *  their full composition label. */
export interface BucketMeta {
  slug: string;
  label: string;
  /** Display order (ascending, hierarchy-based). */
  position: number;
}

/** One stored section comment (M0046): the text a respondent wrote at the
 *  end of a section, about the section as a whole. No score. */
export interface AggregationSectionComment {
  snapshotSectionId: string;
  /** POST-grouping slug, like a response's. */
  evaluatorRole: string;
  comment: string;
}

export interface AggregationInput {
  sections: ReportSection[];
  questions: ReportQuestion[];
  responses: AggregationResponse[];
  /** Section comments (M0046). Text only: they never enter a mean, a count
   *  or the reliability flag. */
  sectionComments: AggregationSectionComment[];
  /** Non-self buckets only. `self` is handled structurally. */
  buckets: BucketMeta[];
  /** Distinct completed ANONYMOUS respondents (from assignments): neither
   *  self nor the feedback owner. Not derivable from `responses`. The name
   *  predates the feedback owner (M0043) and mirrors the database column. */
  nonSelfRespondentCount: number;
  /** Whether this reader sees the self-assessment's comments
   *  (selfCommentsVisible, M0038). Self scores are always included. */
  includeSelfComments: boolean;
}

/** A mean over a set of scores, with how many scores it summarizes. */
export interface ScoreStats {
  /** Arithmetic mean, full precision (UI rounds). */
  mean: number;
  /** Number of response scores behind the mean. */
  count: number;
}

export interface BucketScore {
  slug: string;
  label: string;
  mean: number;
  count: number;
}

/** An anonymous comment, on a question or on a section (M0046). */
export interface QuestionComment {
  /** Post-grouping slug of the bucket the comment came from; never "self".
   *  Lets the client-side bucket filter match without label comparison. */
  bucketSlug: string;
  /** Bucket the comment came from (label for display); never "self". */
  bucketLabel: string;
  text: string;
}

export interface QuestionReport {
  questionId: string;
  sectionId: string;
  text: string;
  /** "Como interpretar esta pergunta" (M0039); null when none. */
  description: string | null;
  /** Non-self mean for this question. Null when no non-self answers. */
  overall: ScoreStats | null;
  /** Per non-self bucket (only buckets with ≥1 answer here), ordered. */
  buckets: BucketScore[];
  /** Self score(s) mean for this question (self is one respondent, so usually
   *  a single score). Null when the cycle has no self-assessment answer. */
  self: number | null;
  /** The self-assessment's comment on this question (identified: the
   *  evaluatee wrote it). Null when there is none or the reader may not see
   *  it (includeSelfComments, M0038). */
  selfComment: string | null;
  /** The feedback owner's comment (M0043), identified by `label` ("Responsável
   *  pelo feedback: Nome"). Null when none. */
  ownerComment: { label: string; text: string } | null;
  /** Anonymous comments only, in stored order (already shuffled by the
   *  worker): never self, never the feedback owner. */
  comments: QuestionComment[];
}

export interface SectionReport {
  sectionId: string;
  name: string;
  /** Non-self mean across the whole section. Null when no non-self answers. */
  overall: ScoreStats | null;
  /** Self mean across the section. Null when no self answers. */
  self: number | null;
  /** Per non-self bucket across the section (only non-empty), ordered. */
  buckets: BucketScore[];
  /** The self-assessment's comment on the section as a whole (M0046), under
   *  the same rule as a question's selfComment. */
  selfComment: string | null;
  /** The identified feedback owner's comment on the section. Only reports
   *  of cycles started before 14/12/2026 can have the owner identified. */
  ownerComment: { label: string; text: string } | null;
  /** Anonymous comments on the section as a whole (M0046), in stored order
   *  (already shuffled by the worker): never self, never an identified
   *  feedback owner. */
  comments: QuestionComment[];
}

export interface RadarAxis {
  sectionId: string;
  name: string;
  /** Non-self section mean (null → axis has no data). */
  overall: number | null;
  /** Self section mean (the overlaid contrast series). */
  self: number | null;
}

export interface ReportData {
  sections: SectionReport[];
  questions: QuestionReport[];
  /** One axis per section, in section order — radar + self overlay. */
  radar: RadarAxis[];
  /** Anonymous respondents only (see AggregationInput). */
  nonSelfRespondentCount: number;
  /** Everyone whose scores feed the means, besides the self-assessment:
   *  the anonymous respondents plus the feedback owner, when they answered.
   *  This is the "N avaliadores" a reader counts in the report. */
  raterCount: number;
  /** True when raterCount is below the reliability threshold; the report
   *  still renders, the UI just flags it as indicative. */
  lowReliability: boolean;
  /** False when the evaluatee has zero non-self answers — the screen shows the
   *  unavailability message and nothing else (the never-cut minimum). */
  hasAnyNonSelf: boolean;
}

function mean(scores: number[]): number | null {
  if (scores.length === 0) return null;
  return scores.reduce((sum, s) => sum + s, 0) / scores.length;
}

function stats(scores: number[]): ScoreStats | null {
  const m = mean(scores);
  return m === null ? null : { mean: m, count: scores.length };
}

function isSelf(role: string): boolean {
  return role === SELF_SLUG;
}

/**
 * Per non-self bucket means over the given responses, ordered by bucket
 * position. Only buckets with at least one response appear. A response whose
 * slug has no bucket meta still gets a bucket (label = slug, sorted last) so
 * it is never invisible.
 */
function bucketScores(
  responses: AggregationResponse[],
  buckets: BucketMeta[],
): BucketScore[] {
  const metaBySlug = new Map(buckets.map((b) => [b.slug, b]));
  const scoresBySlug = new Map<string, number[]>();
  for (const r of responses) {
    if (isSelf(r.evaluatorRole)) continue;
    const list = scoresBySlug.get(r.evaluatorRole) ?? [];
    list.push(r.score);
    scoresBySlug.set(r.evaluatorRole, list);
  }
  const out: BucketScore[] = [];
  for (const [slug, scores] of scoresBySlug) {
    const meta = metaBySlug.get(slug);
    out.push({
      slug,
      label: meta?.label ?? slug,
      mean: mean(scores)!,
      count: scores.length,
    });
  }
  // Known buckets first (by position), unknown slugs last (alphabetical).
  out.sort((a, b) => {
    const pa = metaBySlug.get(a.slug)?.position;
    const pb = metaBySlug.get(b.slug)?.position;
    if (pa !== undefined && pb !== undefined) return pa - pb;
    if (pa !== undefined) return -1;
    if (pb !== undefined) return 1;
    return a.slug.localeCompare(b.slug);
  });
  return out;
}

function nonSelfScores(responses: AggregationResponse[]): number[] {
  return responses.filter((r) => !isSelf(r.evaluatorRole)).map((r) => r.score);
}

function selfScores(responses: AggregationResponse[]): number[] {
  return responses.filter((r) => isSelf(r.evaluatorRole)).map((r) => r.score);
}

/** What the comment helpers read: a question answer or a section comment. */
type CommentSource = { evaluatorRole: string; comment: string | null };

/** The owner is one respondent: at most one comment per question (or per
 *  section), labeled with the bucket label persisted at close (it carries
 *  the name). */
function ownerComment(
  responses: CommentSource[],
  buckets: BucketMeta[],
): { label: string; text: string } | null {
  const answer = responses.find(
    (r) => r.evaluatorRole === FEEDBACK_OWNER_SLUG && r.comment !== null,
  );
  if (!answer?.comment) return null;
  const label =
    buckets.find((b) => b.slug === FEEDBACK_OWNER_SLUG)?.label ??
    "Responsável pelo feedback";
  return { label, text: answer.comment };
}

/** Self is one respondent, so a question (or a section) has at most one
 *  self comment. */
function selfComment(responses: CommentSource[]): string | null {
  return (
    responses.find((r) => isSelf(r.evaluatorRole) && r.comment !== null)
      ?.comment ?? null
  );
}

/** The anonymous comments among the given rows, labeled by bucket: never
 *  self, never the identified feedback owner. Stored order is kept. */
function anonymousComments(
  responses: CommentSource[],
  buckets: BucketMeta[],
): QuestionComment[] {
  return responses
    .filter(
      (r) =>
        !isSelf(r.evaluatorRole) &&
        r.evaluatorRole !== FEEDBACK_OWNER_SLUG &&
        r.comment !== null,
    )
    .map((r) => ({
      bucketSlug: r.evaluatorRole,
      bucketLabel:
        buckets.find((b) => b.slug === r.evaluatorRole)?.label ??
        r.evaluatorRole,
      text: r.comment as string,
    }));
}

/** The comment fields of a section (M0046), under the same rules as a
 *  question's: self apart and only for readers allowed to see it, the
 *  identified owner apart, the rest anonymous. */
function sectionCommentFields(
  comments: AggregationSectionComment[],
  buckets: BucketMeta[],
  includeSelfComments: boolean,
): Pick<SectionReport, "selfComment" | "ownerComment" | "comments"> {
  return {
    selfComment: includeSelfComments ? selfComment(comments) : null,
    ownerComment: ownerComment(comments, buckets),
    comments: anonymousComments(comments, buckets),
  };
}

/**
 * Aggregate one evaluatee's report. See the module header for the invariants
 * (self out of overall; grouping pre-baked into the slug).
 */
export function aggregateReport(input: AggregationInput): ReportData {
  const sections = [...input.sections].sort((a, b) => a.position - b.position);
  const questions = [...input.questions].sort(
    (a, b) => a.position - b.position,
  );

  const responsesByQuestion = new Map<string, AggregationResponse[]>();
  for (const r of input.responses) {
    const list = responsesByQuestion.get(r.snapshotQuestionId) ?? [];
    list.push(r);
    responsesByQuestion.set(r.snapshotQuestionId, list);
  }

  const questionsBySection = new Map<string, ReportQuestion[]>();
  for (const q of questions) {
    const list = questionsBySection.get(q.sectionId) ?? [];
    list.push(q);
    questionsBySection.set(q.sectionId, list);
  }

  const questionReports: QuestionReport[] = questions.map((q) => {
    const rs = responsesByQuestion.get(q.id) ?? [];
    const nonSelf = nonSelfScores(rs);
    const self = mean(selfScores(rs));
    return {
      questionId: q.id,
      sectionId: q.sectionId,
      text: q.text,
      description: q.description,
      overall: stats(nonSelf),
      buckets: bucketScores(rs, input.buckets),
      self,
      selfComment: input.includeSelfComments ? selfComment(rs) : null,
      ownerComment: ownerComment(rs, input.buckets),
      comments: anonymousComments(rs, input.buckets),
    };
  });

  const commentsBySection = new Map<string, AggregationSectionComment[]>();
  for (const comment of input.sectionComments) {
    const list = commentsBySection.get(comment.snapshotSectionId) ?? [];
    list.push(comment);
    commentsBySection.set(comment.snapshotSectionId, list);
  }

  const sectionReports: SectionReport[] = sections.map((section) => {
    const sectionResponses = (questionsBySection.get(section.id) ?? []).flatMap(
      (q) => responsesByQuestion.get(q.id) ?? [],
    );
    return {
      sectionId: section.id,
      name: section.name,
      overall: stats(nonSelfScores(sectionResponses)),
      self: mean(selfScores(sectionResponses)),
      buckets: bucketScores(sectionResponses, input.buckets),
      ...sectionCommentFields(
        commentsBySection.get(section.id) ?? [],
        input.buckets,
        input.includeSelfComments,
      ),
    };
  });

  const radar: RadarAxis[] = sectionReports.map((s) => ({
    sectionId: s.sectionId,
    name: s.name,
    overall: s.overall?.mean ?? null,
    self: s.self,
  }));

  const hasAnyNonSelf = input.responses.some((r) => !isSelf(r.evaluatorRole));

  const ownerAnswered = input.responses.some(
    (r) => r.evaluatorRole === FEEDBACK_OWNER_SLUG,
  );
  const raterCount = input.nonSelfRespondentCount + (ownerAnswered ? 1 : 0);

  return {
    sections: sectionReports,
    questions: questionReports,
    radar,
    nonSelfRespondentCount: input.nonSelfRespondentCount,
    raterCount,
    lowReliability: isLowReliability(raterCount),
    hasAnyNonSelf,
  };
}
