import Link from "next/link";

/**
 * Sonar — what the respondent is told about who reads their answers, above
 * the questions. PRIVACY-RELEVANT (docs/ANONYMITY.md §3.14, M0038).
 *
 * Evaluating someone else: the anonymity notice, plus the writing-style risk
 * banner when comments are required.
 *
 * Feedback owner (M0043, §3.16): identified too. The owner answers under
 * their own name; the notice says who reads it and that it counts in the
 * final score, and that the other evaluators stay anonymous.
 *
 * Self-assessment: identified by nature (only the evaluatee can have written
 * it), so it gets its own notice instead of the anonymity one, and no
 * writing-style banner. What the notice promises follows the cycle's
 * `self_assessment_disclosed` flag, the same rule the report applies
 * (src/lib/reports/self-comment-access.ts):
 *   - disclosed (cycles since M0038): scores and comments reach every reader
 *     of the report;
 *   - not disclosed (older cycles): scores reach every reader, comments only
 *     the evaluatee.
 */
export function RespondentNotice({
  isSelf,
  isFeedbackOwner,
  evaluateeName,
  selfAssessmentDisclosed,
  commentsRequired,
  totalQuestions,
}: {
  isSelf: boolean;
  isFeedbackOwner: boolean;
  evaluateeName: string;
  selfAssessmentDisclosed: boolean;
  commentsRequired: boolean;
  totalQuestions: number;
}) {
  if (isFeedbackOwner) {
    return (
      <FeedbackOwnerNotice
        evaluateeName={evaluateeName}
        totalQuestions={totalQuestions}
      />
    );
  }
  if (isSelf) {
    return (
      <SelfAssessmentNotice
        disclosed={selfAssessmentDisclosed}
        totalQuestions={totalQuestions}
      />
    );
  }
  return (
    <>
      <AnonymityNotice totalQuestions={totalQuestions} />
      {commentsRequired && <CommentsRiskBanner />}
    </>
  );
}

const NOTICE_BOX =
  "rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-secondary";

function questionCount(totalQuestions: number) {
  return (
    <>
      <strong className="text-text-primary">{totalQuestions}</strong>{" "}
      {totalQuestions === 1 ? "pergunta" : "perguntas"}
    </>
  );
}

function SelfAssessmentNotice({
  disclosed,
  totalQuestions,
}: {
  disclosed: boolean;
  totalQuestions: number;
}) {
  return (
    <div className={NOTICE_BOX}>
      <p>
        <strong className="text-text-primary">
          Esta autoavaliação é identificada.
        </strong>{" "}
        Diferente das outras avaliações, ela não é anônima: só você pode tê-la
        escrito.{" "}
        {disclosed ? (
          <>
            Suas notas e seus comentários aparecem no seu relatório, lido por
            você, pelo responsável pelo seu feedback e pela administração da
            empresa.
          </>
        ) : (
          <>
            Suas notas aparecem no seu relatório, lido por você e pela
            administração da empresa. Seus comentários aparecem só para você.
          </>
        )}
      </p>
      <p className="mt-2">
        Não dá para salvar e continuar depois. Esta avaliação tem{" "}
        {questionCount(totalQuestions)}; responda de uma só vez. Se fechar o
        navegador antes de enviar, o progresso é perdido e você precisará
        responder novamente.
      </p>
    </div>
  );
}

function FeedbackOwnerNotice({
  evaluateeName,
  totalQuestions,
}: {
  evaluateeName: string;
  totalQuestions: number;
}) {
  return (
    <div className={NOTICE_BOX}>
      <p>
        <strong className="text-text-primary">
          Esta avaliação é identificada.
        </strong>{" "}
        Você é o responsável pelo feedback de {evaluateeName}: suas notas e
        seus comentários aparecem com o seu nome no relatório, lido por{" "}
        {evaluateeName} e pela administração, e entram na nota final. As
        avaliações das outras pessoas continuam anônimas.
      </p>
      <p className="mt-2">
        Não dá para salvar e continuar depois. Esta avaliação tem{" "}
        {questionCount(totalQuestions)}; responda de uma só vez. Se fechar o
        navegador antes de enviar, o progresso é perdido e você precisará
        responder novamente.
      </p>
    </div>
  );
}

function AnonymityNotice({ totalQuestions }: { totalQuestions: number }) {
  return (
    <div className={NOTICE_BOX}>
      <p>
        O Sonar protege o anonimato de quem responde{" "}
        <strong className="text-text-primary">por arquitetura</strong>: ao
        enviar, suas respostas vão para uma área temporária e, quando o ciclo
        encerra, são embaralhadas e agrupadas com as de outras pessoas antes
        de virarem registro. Elas são gravadas{" "}
        <strong className="text-text-primary">
          sem o seu nome e sem a sua conta
        </strong>
        ; o relatório mostra só resultados agrupados.
      </p>
      <p className="mt-2">
        É por isso que não dá para salvar e continuar depois — não associamos
        respostas parciais ao seu usuário. Esta avaliação tem{" "}
        {questionCount(totalQuestions)}; responda de uma só vez. Se fechar o
        navegador antes de enviar, o progresso é perdido e você precisará
        responder novamente.
      </p>
      <p className="mt-2">
        <Link
          href="/docs/anonimato"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-sonar-700 underline underline-offset-2"
        >
          Como o anonimato funciona (e seus limites) →
        </Link>
      </p>
    </div>
  );
}

function CommentsRiskBanner() {
  return (
    <div className="rounded-[var(--radius-md)] border border-border-subtle border-l-4 border-l-[var(--color-danger)] bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
      Comentários são obrigatórios neste ciclo, o que aumenta o risco de
      identificação por estilo de escrita.{" "}
      <Link
        href="/docs/comments-risk"
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-[var(--color-danger)] underline"
      >
        Saiba mais
      </Link>
      .
    </div>
  );
}
