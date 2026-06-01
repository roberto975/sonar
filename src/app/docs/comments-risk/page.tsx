import type { Metadata } from "next";
import Link from "next/link";

/**
 * Internal render of docs/COMMENTS_RISK.md, linked from the cycle
 * wizard (Step1Basics banner) and — in Sprint 3 — the response screen,
 * whenever mandatory comments are enabled. Kept as an authenticated
 * in-app page (the proxy gates everything not in its allowlist) rather
 * than an external GitHub link, because the repo is private until
 * launch; once public, the canonical source stays docs/COMMENTS_RISK.md.
 *
 * Content mirrors docs/COMMENTS_RISK.md — keep the two in sync when the
 * doc changes (it is the source of truth).
 */

export const metadata: Metadata = {
  title: "Risco de comentários obrigatórios — Sonar",
  description:
    "Por que tornar comentários obrigatórios aumenta o risco de identificação dos respondentes, e o que isso significa na prática.",
};

export default function CommentsRiskPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <article className="flex flex-col gap-6 text-text-secondary">
        <header className="flex flex-col gap-3">
          <h1
            className="text-2xl font-extrabold text-text-primary"
            style={{ letterSpacing: "-0.02em" }}
          >
            Risco de comentários obrigatórios
          </h1>
          <p className="text-sm">
            Tornar comentários obrigatórios em um ciclo de avaliação{" "}
            <strong className="text-text-primary">
              aumenta significativamente o risco de identificação dos
              respondentes
            </strong>
            . Se você é admin e está prestes a ativar essa opção, leia esta
            página antes de decidir.
          </p>
        </header>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-text-primary">
            Por que comentários obrigatórios são problemáticos
          </h2>
          <p>
            A arquitetura do Sonar garante anonimato no plano técnico: nenhum
            vínculo é armazenado entre uma resposta e quem a enviou. Mas
            comentários textuais introduzem um vetor que a arquitetura{" "}
            <strong className="text-text-primary">não consegue proteger</strong>
            : o estilo de escrita.
          </p>
          <p>
            Quando alguém é <em>obrigado</em> a escrever um comentário, mesmo
            sem ter o que dizer, tende a produzir frases curtas, específicas e
            identificáveis — o oposto do que queremos.
          </p>
          <p>Frases curtas e obrigatórias são mais identificáveis porque:</p>
          <ol className="flex list-decimal flex-col gap-2 pl-6">
            <li>
              <strong className="text-text-primary">
                Bordões pessoais aparecem mais
              </strong>{" "}
              — sem tempo de pensar, a pessoa escreve do jeito que fala.
            </li>
            <li>
              <strong className="text-text-primary">
                O estilo de escrita fica evidente
              </strong>{" "}
              — gírias, regionalismos, marcas pessoais.
            </li>
            <li>
              <strong className="text-text-primary">
                O volume reduzido facilita a correlação
              </strong>{" "}
              — em ciclos pequenos, reconhecer 2 ou 3 estilos basta para
              triangular o resto.
            </li>
            <li>
              <strong className="text-text-primary">
                Conteúdo factual idiossincrático
              </strong>{" "}
              — sem feedback substantivo, recorre-se a fatos específicos (“você
              me ajudou naquele bug em fevereiro”), que são auto-identificadores.
            </li>
          </ol>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-text-primary">
            O que o Sonar pode e não pode fazer
          </h2>
          <p className="text-text-primary">Pode (e faz):</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>Não armazenar vínculo entre comentário e autor.</li>
            <li>
              Embaralhar a ordem dos comentários antes de exibir, eliminando a
              ordem de submissão como pista.
            </li>
            <li>
              Agrupar comentários de classes com poucos respondentes para não
              revelar o papel do autor.
            </li>
            <li>
              Oferecer orientação e um prompt de normalização ao respondente
              antes do envio.
            </li>
          </ul>
          <p className="text-text-primary">Não pode:</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>Reescrever o texto do respondente automaticamente.</li>
            <li>Detectar com garantia se um texto é auto-identificador.</li>
            <li>Forçar o respondente a se proteger.</li>
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-text-primary">
            A decisão é sua, mas seja honesto com sua equipe
          </h2>
          <p>
            Ativar comentários obrigatórios é um trade-off legítimo:{" "}
            <strong className="text-text-primary">ganho</strong> de mais material
            qualitativo no relatório, ao{" "}
            <strong className="text-text-primary">custo</strong> de maior risco
            de identificação por estilo — especialmente em ciclos com poucos
            respondentes por classe. Se ativar, recomendamos comunicar a
            obrigatoriedade com antecedência, direcionar a equipe às boas
            práticas, e considerar a alternativa de manter opcional reforçando
            que comentários ajudam muito o avaliado.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-text-primary">
            Quando comentários obrigatórios fazem sentido
          </h2>
          <ul className="flex list-disc flex-col gap-1.5 pl-6">
            <li>
              Cultura organizacional madura, onde feedback escrito já é prática
              cuidadosa.
            </li>
            <li>
              Ciclos grandes (10+ respondentes por avaliado), em que o volume
              dilui o estilo individual.
            </li>
            <li>
              Feedback de desenvolvimento (não avaliação de performance), onde a
              identificação é menos sensível.
            </li>
          </ul>
          <p>
            Em ciclos pequenos (3–5 respondentes por avaliado), para avaliações
            com peso na carreira,{" "}
            <strong className="text-text-primary">
              recomendamos manter comentários opcionais
            </strong>
            .
          </p>
        </section>

        <footer className="border-t border-border-subtle pt-5 text-sm">
          <Link
            href="/admin/ciclos"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            ← Voltar
          </Link>
        </footer>
      </article>
    </main>
  );
}
