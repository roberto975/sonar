/**
 * "Como interpretar esta pergunta" (M0039, board item 2): the admin's
 * guidance for a question, collapsed under it on the evaluation screen and in
 * the report. A native <details>, so it works without JavaScript and in both
 * server and client components. Renders nothing when the question has none.
 */
export function QuestionInterpretation({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <details className="group text-sm text-text-secondary">
      <summary className="cursor-pointer list-none text-xs font-medium text-sonar-700 [&::-webkit-details-marker]:hidden">
        <span className="inline-block transition-transform group-open:rotate-90">
          ›
        </span>{" "}
        Como interpretar esta pergunta
      </summary>
      <p className="mt-1.5 whitespace-pre-line border-l-2 border-border-default pl-3">
        {text}
      </p>
    </details>
  );
}
