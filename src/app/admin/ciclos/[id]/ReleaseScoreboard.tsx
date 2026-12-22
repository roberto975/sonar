import { type ReleaseScore } from "../queries";

/**
 * "Devolutivas" on the cycle page (board request 21/12/2026, item 2;
 * CLAUDE.md §6, decision 10): for each feedback owner, how many of the
 * people they give feedback to they have released before the cycle's date.
 *
 * COUNTS ONLY, by owner: no evaluatee is named, as the board asked. The
 * total includes people without a report, for whom the owner releases the
 * notice instead.
 *
 * The caption says what the number is not: it counts clicks on "Liberar",
 * and the system cannot tell whether the conversation happened
 * (docs/ANONYMITY.md §3.15).
 */
export function ReleaseScoreboard({
  scores,
  releaseDate,
  dateReached,
}: {
  scores: ReleaseScore[];
  /** The cycle's release date, DD/MM/AAAA. */
  releaseDate: string;
  /** The date has come: everyone reads, released early or not. */
  dateReached: boolean;
}) {
  const released = scores.reduce((sum, score) => sum + score.released, 0);
  const total = scores.reduce((sum, score) => sum + score.total, 0);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-text-secondary">
        {dateReached
          ? `Desde ${releaseDate} todos leem o próprio relatório. Antes dessa data, cada responsável pelo feedback liberou:`
          : `Quantas pessoas cada responsável pelo feedback já liberou antes de ${releaseDate}. Quem não for liberado lê o próprio relatório nessa data.`}
      </p>
      <ul className="flex flex-col gap-2">
        {scores.map((score) => (
          <ScoreRow key={score.ownerId} score={score} />
        ))}
      </ul>
      <p className="text-xs text-text-secondary">
        Total: {released} de {total}. Entram na conta também as pessoas que
        ficaram sem relatório: para elas, o responsável libera o aviso. O
        número mostra liberações registradas no Sonar, não se a conversa de
        devolutiva aconteceu.
      </p>
    </div>
  );
}

function ScoreRow({ score }: { score: ReleaseScore }) {
  const done = score.released === score.total;
  const pct =
    score.total === 0 ? 0 : Math.round((score.released / score.total) * 100);
  const token = done ? "var(--color-success)" : "var(--sonar-500)";

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle px-4 py-2">
      <span className="text-sm text-text-primary">{score.ownerName}</span>
      <div className="flex items-center gap-3">
        <div
          className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-shallow"
          aria-hidden="true"
        >
          <div
            className="h-full"
            style={{ width: `${pct}%`, background: token }}
          />
        </div>
        <span
          className="text-sm font-medium tabular-nums"
          style={{ color: done ? token : "var(--text-primary)" }}
        >
          {score.released} de {score.total}
        </span>
      </div>
    </li>
  );
}
