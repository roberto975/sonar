"use client";

import { useState } from "react";

import type { AssignmentForResponse } from "../queries";
import EvaluationForm from "./EvaluationForm";
import { EvaluationIntro } from "./EvaluationIntro";

/**
 * Sonar — one sitting of an evaluation: the introduction with the
 * declaration first, then the questions (board request 14/12/2026).
 *
 * Both steps live in this component's state, on the same URL. Nothing is
 * written before the final submit (docs/ANONYMITY.md §3.9), so "the
 * respondent declared" is not a fact the server ever learns: it only
 * decides which of the two the browser shows. A reload starts over from the
 * introduction.
 */
export default function EvaluationSession({
  assignment,
}: {
  assignment: AssignmentForResponse;
}) {
  const [started, setStarted] = useState(false);

  // A questionnaire without questions has nothing to introduce: the form
  // says so.
  if (started || assignment.sections.length === 0) {
    return <EvaluationForm assignment={assignment} />;
  }

  return (
    <EvaluationIntro
      assignment={assignment}
      onStart={() => {
        setStarted(true);
        // The form replaces a page the reader scrolled to the bottom of.
        window.scrollTo({ top: 0 });
      }}
    />
  );
}
