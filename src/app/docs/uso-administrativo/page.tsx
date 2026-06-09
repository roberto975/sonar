import type { Metadata } from "next";
import Link from "next/link";

/**
 * Explains why 360 results lose quality when used for administrative
 * decisions (promotion, pay, dismissal) instead of personal development.
 * Linked from the cycle-creation wizard ("Saiba mais"). Honest about the
 * boundary: Sonar CANNOT technically stop a company from using the results
 * administratively — the data leaves the platform — so the defense is
 * transparency + contract + this guidance, not a code lock. Mirrors
 * docs/LIMITS.md (source of truth); keep the two in sync.
 */

export const metadata: Metadata = {
  title: "Por que o Sonar é para desenvolvimento, não para decisões administrativas — Sonar",
  description:
    "Usar os resultados de uma avaliação 360 para promover, remunerar ou desligar pessoas enviesa as respostas e degrada a qualidade dos dados. Veja o que a literatura mostra e por que o Sonar desaconselha esse uso.",
};

export default function AdministrativeUsePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <article className="flex flex-col gap-6 text-base leading-relaxed text-text-secondary">
        <header className="flex flex-col gap-3">
          <h1
            className="text-2xl font-extrabold text-text-primary"
            style={{ letterSpacing: "-0.02em" }}
          >
            Por que o Sonar é para desenvolvimento, não para decisões
            administrativas
          </h1>
          <p>
            O Sonar é desenhado para promover o{" "}
            <strong className="text-text-primary">
              desenvolvimento pessoal
            </strong>
            : ajudar cada avaliado a enxergar como é percebido e onde pode
            crescer. Quando os mesmos resultados passam a alimentar decisões{" "}
            <strong className="text-text-primary">administrativas</strong>{" "}
            — promoção, remuneração, bônus ou desligamento — a qualidade dos
            dados cai de forma documentada. Esta página explica por quê.
          </p>
        </header>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Por que o uso administrativo enviesa as respostas
          </h2>
          <p>
            Quando um avaliador sabe que a nota dele pode promover ou demitir um
            colega, a motivação muda: deixa de ser{" "}
            <em>“dar a avaliação mais precisa”</em> e passa a ser{" "}
            <em>“dar a nota que produz o resultado que eu quero”</em>. Isso se
            manifesta em duas direções:
          </p>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>
              <strong className="text-text-primary">
                Inflação (mais comum)
              </strong>{" "}
              — o avaliador puxa as notas para cima para proteger um colega,
              evitar conflito ou não carregar a culpa de prejudicar alguém.
              Resultado: todo mundo vira “ótimo”, e o relatório perde a variação
              que tornaria o feedback útil.
            </li>
            <li>
              <strong className="text-text-primary">Deflação</strong> — menos
              frequente, mas mais tóxica: alguém rebaixa as notas para
              prejudicar um rival ou empurrar uma demissão.
            </li>
          </ul>
          <p>
            Há ainda um efeito de segunda ordem: quando a equipe percebe que o
            anonimato pode não bastar contra consequências reais, as pessoas
            param de escrever feedback honesto — e aí o instrumento inteiro
            perde valor.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            O que a evidência mostra
          </h2>
          <p>
            Não é opinião: a literatura de avaliação 360 é consistente nesse
            ponto.
          </p>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>
              A confiabilidade entre avaliadores cai quando os dados são usados
              para fins administrativos em vez de desenvolvimento (cerca de{" "}
              <strong className="text-text-primary">0,45 vs 0,69</strong>).
            </li>
            <li>
              O ganho de desempenho após o processo é muito maior quando o uso é
              de desenvolvimento (
              <strong className="text-text-primary">d ≈ 0,25 vs 0,08</strong> —
              Smither, London &amp; Reilly, 2005).
            </li>
            <li>
              Notas coletadas com consequências atreladas sofrem mais viés de
              avaliador (leniência, “halo”, retaliação).
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            O que o Sonar pode e não pode fazer
          </h2>
          <p>
            Honestidade sobre os limites faz parte do produto. O Sonar{" "}
            <strong className="text-text-primary">
              não consegue impedir tecnicamente
            </strong>{" "}
            que uma empresa use os resultados de forma administrativa: o
            relatório é entregue ao avaliado e à organização, e o que se faz com
            ele depois está fora do alcance do sistema. Não existe um “bloqueio”
            de código para isso — seria falso prometer um.
          </p>
          <p>
            O que o Sonar faz é o que está ao seu alcance:{" "}
            <strong className="text-text-primary">
              desencorajar esse uso com transparência
            </strong>{" "}
            (esta página e o aviso na criação do ciclo), preservar o anonimato
            por arquitetura para reduzir o viés de retaliação, e deixar
            registrado — aqui e no contrato com a empresa — que o uso
            administrativo é desaconselhado pela literatura. A defesa é
            honestidade e combinação prévia, não um cadeado técnico.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Recomendação
          </h2>
          <p>
            Use o Sonar para desenvolvimento. Se a organização precisa que o 360
            informe alguma decisão, trate-o como{" "}
            <strong className="text-text-primary">
              um insumo entre vários
            </strong>{" "}
            — nunca como a nota que decide sozinha — e seja transparente com a
            equipe sobre como os resultados serão usados <em>antes</em> de abrir
            o ciclo. Quanto mais alto o peso na carreira, mais as respostas
            tendem a se afastar da realidade.
          </p>
        </section>

        <footer className="border-t border-border-subtle pt-5 text-sm">
          <Link
            href="/docs/anonimato"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            Leia também: Como o Sonar protege o anonimato →
          </Link>
        </footer>
      </article>
    </main>
  );
}
