import type { Metadata } from "next";
import Link from "next/link";

/**
 * Guidance for respondents on writing comments that don't compromise their
 * anonymity, linked from the response screen and the cycle wizard. Framed
 * constructively (how to write safely), not as a warning against the
 * feature — the platform offers comments, so the page empowers the user
 * rather than discouraging the admin. Mirrors docs/COMMENTS_RISK.md (source
 * of truth); keep the two in sync.
 */

export const metadata: Metadata = {
  title: "Comentários anônimos: como escrever sem se identificar — Sonar",
  description:
    "O Sonar não guarda quem escreveu cada comentário, mas o estilo de escrita pode entregar a autoria. Veja como escrever um comentário útil e anônimo: normalizar a linguagem, evitar bordões e referências específicas.",
};

export default function CommentsRiskPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <article className="flex flex-col gap-6 text-base leading-relaxed text-text-secondary">
        <header className="flex flex-col gap-3">
          <h1
            className="text-2xl font-extrabold text-text-primary"
            style={{ letterSpacing: "-0.02em" }}
          >
            Como escrever comentários protegendo seu anonimato
          </h1>
          <p>
            Comentários são a parte mais valiosa de uma avaliação 360 — é onde o
            feedback vira algo acionável. O Sonar{" "}
            <strong className="text-text-primary">
              não guarda nenhum vínculo entre você e o que você escreve
            </strong>{" "}
            e embaralha os comentários antes de exibir. O único fator que a
            arquitetura não controla é o <strong className="text-text-primary">
            seu estilo de escrita</strong>. Esta página mostra como escrever um
            comentário útil sem que ele possa ser atribuído a você.
          </p>
        </header>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Como o estilo de escrita pode te identificar
          </h2>
          <p>
            Quem lê o relatório pode tentar reconhecer quem escreveu pela forma,
            não pelo conteúdo. Os sinais mais comuns:
          </p>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>
              <strong className="text-text-primary">Bordões e gírias</strong> —
              expressões que você usa no dia a dia e as pessoas associam a você.
            </li>
            <li>
              <strong className="text-text-primary">
                Referências factuais específicas
              </strong>{" "}
              — “você me ajudou naquele bug em fevereiro” aponta direto para
              quem viveu aquele episódio.
            </li>
            <li>
              <strong className="text-text-primary">Marcas de estilo</strong> —
              regionalismos, pontuação peculiar, frases muito curtas ou muito
              longas.
            </li>
          </ul>
          <p>
            O risco é maior em ciclos pequenos, onde reconhecer dois ou três
            estilos já ajuda a deduzir o resto.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Como escrever um comentário útil
          </h2>
          <ol className="flex list-decimal flex-col gap-2 pl-6">
            <li>
              <strong className="text-text-primary">O comportamento</strong>{" "}
              que você observou, como um padrão (não um episódio com data).
            </li>
            <li>
              <strong className="text-text-primary">O impacto</strong> dele no
              trabalho ou no time.
            </li>
            <li>
              <strong className="text-text-primary">Uma sugestão</strong> do
              que manter ou mudar.
            </li>
          </ol>
          <p>
            Exemplo: “Costuma avisar dos atrasos só no dia da entrega, o que
            deixa o time sem tempo de replanejar. Avisar assim que perceber o
            risco ajudaria muito.”
          </p>
          <p>
            Ao responder, o Sonar recusa comentários com menos de 20
            caracteres, com letra ou trecho repetido, sequência de teclado,
            texto sem palavras ou igual ao de outra pergunta. Siglas,
            abreviações curtas, números e links passam. O campo aceita até
            999 caracteres. O aviso aparece no campo e as outras respostas
            continuam na tela. O texto recusado não é guardado em lugar
            nenhum.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Como escrever um comentário anônimo
          </h2>
          <ol className="flex list-decimal flex-col gap-2 pl-6">
            <li>
              <strong className="text-text-primary">
                Normalize o texto com uma IA.
              </strong>{" "}
              Escreva o que quer dizer e peça a uma IA (ChatGPT, Claude…) que
              reescreva em linguagem neutra e impessoal. É a forma mais simples
              de apagar o seu estilo sem perder o conteúdo. Use o prompt abaixo.
            </li>
            <li>
              <strong className="text-text-primary">
                Foque no comportamento, de forma geral.
              </strong>{" "}
              “Poderia comunicar prazos com mais antecedência” protege mais do
              que “não me avisou do atraso na sprint passada”.
            </li>
            <li>
              <strong className="text-text-primary">
                Evite bordões, gírias e regionalismos.
              </strong>{" "}
              Prefira frases completas e linguagem comum.
            </li>
            <li>
              <strong className="text-text-primary">
                Evite fatos que só você viveu.
              </strong>{" "}
              Episódios específicos, datas e projetos pontuais são
              auto-identificadores.
            </li>
          </ol>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Prompt de normalização (copie e cole)
          </h2>
          <p>
            Cole o prompt abaixo numa IA, junto com o seu rascunho, antes de
            enviar:
          </p>
          <blockquote className="rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm">
            Reescreva o texto de feedback abaixo mantendo o conteúdo e o tom
            respeitoso, mas removendo qualquer marca de estilo pessoal: elimine
            gírias, bordões, regionalismos e referências a fatos ou episódios
            específicos que possam identificar quem escreveu. Use linguagem
            neutra, impessoal e em frases completas. Devolva apenas o texto
            reescrito.
            <br />
            <br />
            Texto: [cole seu comentário aqui]
          </blockquote>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Se você administra o ciclo
          </h2>
          <p>
            O ciclo tem dois controles independentes: comentários obrigatórios{" "}
            <strong className="text-text-primary">por pergunta</strong> e
            comentário obrigatório{" "}
            <strong className="text-text-primary">por seção</strong> (um campo
            no fim de cada seção, sobre a seção como um todo, que existe em
            todo ciclo novo). Obrigar por seção pede menos texto que obrigar
            por pergunta, então expõe menos o estilo de quem escreve; ainda
            assim é texto obrigatório, e o que segue vale para os dois.
          </p>
          <p>
            Tornar comentários obrigatórios é um trade-off legítimo: rende mais
            material qualitativo, mas, em respostas curtas e obrigatórias, o
            estilo pessoal fica mais visível — especialmente em ciclos com
            poucos respondentes por classe. Se ativar a obrigatoriedade,
            comunique isso à equipe com antecedência e aponte estas orientações.
            Em ciclos pequenos com peso na carreira, considere manter os
            comentários opcionais, reforçando que eles ajudam muito o avaliado.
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
