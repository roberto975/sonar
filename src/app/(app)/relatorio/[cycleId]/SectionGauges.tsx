/**
 * Sonar — per-section detail for the 360 report. PRIVACY-RELEVANT
 * (docs/PRODUCT.md "Meu relatório").
 *
 * One gauge per section: a 1→5 track running red → amber → green, with the
 * evaluators' mean as a ▼ marker above and the self-assessment as a ▲ marker
 * below — self is shown as its own marker, NEVER blended into the evaluators'
 * value (decision 2026-06-09). Each section expands (native <details>, no
 * client JS) to the same gauge per question.
 *
 * The red→green ramp encodes "higher = better", which holds for the Likert
 * scales the product ships (agreement / frequency / satisfaction, 1 low → 5
 * high). If a future scale inverts that, this ramp would need a per-scale
 * direction flag — noted, not needed yet.
 *
 * Per-category breakdown ("Líderes + Gestores", §3.5 grouping) surfaces via
 * the bucket filter in ReportExplorer (2026-06-10): the parent passes the
 * already-filtered sections/questions plus `evaluatorsLabel` naming the
 * series. The marker legend lives once in the explorer's section header, not
 * here.
 */

import { QuestionInterpretation } from "@/components/QuestionInterpretation";
import {
  type QuestionComment,
  type QuestionReport,
  type SectionReport,
} from "@/lib/reports/aggregate";

const MIN_SCORE = 1;
const MAX_SCORE = 5;

/** 1→0%, 5→100% along the 1-5 axis. */
function axisPercent(value: number): number {
  const clamped = Math.min(MAX_SCORE, Math.max(MIN_SCORE, value));
  return ((clamped - MIN_SCORE) / (MAX_SCORE - MIN_SCORE)) * 100;
}

function formatScore(value: number | null): string {
  if (value === null) return "—";
  return value.toFixed(1).replace(".", ",");
}

/** A triangle marker positioned along the gauge. `dir` = which way it points;
 *  `above` places it over the track (evaluators) vs under it (self). */
function Marker({
  value,
  color,
  above,
}: {
  value: number;
  color: string;
  above: boolean;
}) {
  return (
    <span
      aria-hidden
      className="absolute"
      style={{
        left: `${axisPercent(value)}%`,
        transform: "translateX(-50%)",
        [above ? "bottom" : "top"]: "calc(100% + 1px)",
        width: 0,
        height: 0,
        borderLeft: "4px solid transparent",
        borderRight: "4px solid transparent",
        ...(above
          ? { borderTop: `6px solid ${color}` }
          : { borderBottom: `6px solid ${color}` }),
      }}
    />
  );
}

function Gauge({
  overall,
  self,
}: {
  overall: number | null;
  self: number | null;
}) {
  return (
    <div className="relative my-2 h-2 w-full rounded-full"
      style={{
        background:
          "linear-gradient(to right, var(--color-danger), var(--color-warning), var(--color-success))",
      }}
    >
      {overall !== null && (
        <Marker value={overall} color="var(--sonar-500)" above />
      )}
      {self !== null && (
        <Marker value={self} color="var(--text-secondary)" above={false} />
      )}
    </div>
  );
}

function ScoreRow({
  label,
  overall,
  self,
  emphasis,
  seriesLabel,
}: {
  label: string;
  overall: number | null;
  self: number | null;
  emphasis?: boolean;
  /** What the ▼ series is called — "Avaliadores" or the filtered bucket. */
  seriesLabel: string;
}) {
  return (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between gap-3">
        <span
          className={
            emphasis
              ? "text-sm font-medium text-text-primary"
              : "text-sm text-text-secondary"
          }
        >
          {label}
        </span>
        <span className="shrink-0 text-xs text-text-secondary">
          {seriesLabel}{" "}
          <strong className="text-text-primary">{formatScore(overall)}</strong>
          {self !== null && (
            <>
              {" · Você "}
              <strong className="text-text-primary">{formatScore(self)}</strong>
            </>
          )}
        </span>
      </div>
      <Gauge overall={overall} self={self} />
    </div>
  );
}

/**
 * Anonymous, shuffled comments for a question, or for a section as a whole
 * (M0046; `title` says which). Order is already randomized at
 * write time (the closing shuffle global Fisher-Yates), and NO attribution is
 * shown — only the comment text crosses to the reader (docs/ANONYMITY.md §3.4;
 * the respondent owns stylometric risk, see docs/COMMENTS_RISK.md). Per-category
 * attribution is a later slice (it needs the §3.5 label reconstruction).
 */
function CommentList({
  comments,
  title = "Comentários dos avaliadores",
}: {
  comments: QuestionComment[];
  title?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-text-tertiary">
        {title} ({comments.length})
      </span>
      <ul className="flex flex-col gap-1.5">
        {comments.map((comment, i) => (
          <li
            key={i}
            className="border-l-2 border-border-default pl-3 text-sm text-text-secondary"
          >
            {comment.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * An identified comment, labeled with its author: the self-assessment's
 * (M0038, only for readers allowed to see it) or the feedback owner's
 * (M0043, "Responsável pelo feedback: Nome"). Never mixed with the
 * anonymous comments.
 */
function IdentifiedComment({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-text-tertiary">{label}</span>
      <p className="border-l-2 border-text-primary pl-3 text-sm text-text-secondary">
        {text}
      </p>
    </div>
  );
}

/**
 * What the respondents wrote at the end of the section, about the section
 * as a whole (M0046). Same rules as a question's comments: the
 * self-assessment's and an identified feedback owner's are labeled and
 * apart, the rest are anonymous. Nothing is drawn when there are none
 * (cycles without the field, or a filter that leaves no comment).
 */
function SectionComments({ section }: { section: SectionReport }) {
  const hasAny =
    section.selfComment !== null ||
    section.ownerComment !== null ||
    section.comments.length > 0;
  if (!hasAny) return null;
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-border-subtle pl-5 pt-3">
      <span className="text-sm font-medium text-text-primary">
        Comentários sobre a seção
      </span>
      {section.selfComment !== null && (
        <IdentifiedComment
          label="Comentário da autoavaliação"
          text={section.selfComment}
        />
      )}
      {section.ownerComment && (
        <IdentifiedComment
          label={section.ownerComment.label}
          text={section.ownerComment.text}
        />
      )}
      {section.comments.length > 0 && (
        <CommentList
          comments={section.comments}
          title="Comentários dos avaliadores sobre a seção"
        />
      )}
    </div>
  );
}

export function SectionGauges({
  sections,
  questions,
  evaluatorsLabel = "Avaliadores",
}: {
  sections: SectionReport[];
  questions: QuestionReport[];
  /** What the ▼ series is called — "Avaliadores", or the selected bucket's
   *  label when the report is filtered (decision 2026-06-10). */
  evaluatorsLabel?: string;
}) {
  const questionsBySection = new Map<string, QuestionReport[]>();
  for (const q of questions) {
    const list = questionsBySection.get(q.sectionId) ?? [];
    list.push(q);
    questionsBySection.set(q.sectionId, list);
  }

  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) => {
        const sectionQuestions = questionsBySection.get(section.sectionId) ?? [];
        return (
          <details
            key={section.sectionId}
            className="group rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-4 py-3"
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
              <span className="text-text-tertiary transition-transform group-open:rotate-90">
                ›
              </span>
              <div className="flex-1">
                <ScoreRow
                  label={section.name}
                  overall={section.overall?.mean ?? null}
                  self={section.self}
                  emphasis
                  seriesLabel={evaluatorsLabel}
                />
              </div>
            </summary>

            {sectionQuestions.length > 0 && (
              <div className="mt-3 flex flex-col gap-2.5 border-t border-border-subtle pl-5 pt-3">
                {sectionQuestions.map((q) => (
                  <div key={q.questionId} className="flex flex-col gap-2">
                    <ScoreRow
                      label={q.text}
                      overall={q.overall?.mean ?? null}
                      self={q.self}
                      seriesLabel={evaluatorsLabel}
                    />
                    <QuestionInterpretation text={q.description} />
                    {q.selfComment !== null && (
                      <IdentifiedComment
                        label="Comentário da autoavaliação"
                        text={q.selfComment}
                      />
                    )}
                    {q.ownerComment && (
                      <IdentifiedComment
                        label={q.ownerComment.label}
                        text={q.ownerComment.text}
                      />
                    )}
                    {q.comments.length > 0 && (
                      <CommentList comments={q.comments} />
                    )}
                  </div>
                ))}
              </div>
            )}

            <SectionComments section={section} />
          </details>
        );
      })}
    </div>
  );
}
