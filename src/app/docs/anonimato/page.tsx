import type { Metadata } from "next";
import Link from "next/link";

/**
 * User-facing explainer of Sonar's anonymity model, linked from the
 * response screen's top notice. Honest framing per CLAUDE.md §2.2:
 * "anonimato auditável", never an absolute promise — the limits are
 * stated, not hidden. Content summarizes docs/ANONYMITY.md (the source of
 * truth) for a non-technical reader.
 *
 * PUBLIC since the landing page shipped: /docs/* is allowlisted in the
 * proxy matcher (src/proxy.ts) because the landing footer links here and
 * a trust page behind a login wall defeats its purpose. No session is
 * read anywhere in it. The metadata below makes it indexable.
 */

export const metadata: Metadata = {
  title: "Como o Sonar protege o anonimato — Sonar",
  description:
    "Anonimato auditável: o Sonar não guarda vínculo entre você e suas respostas, que passam por um buffer temporário e são embaralhadas e agregadas com as de outras pessoas antes de virarem registro. Veja como funciona — e os limites honestos do modelo.",
};

export default function AnonimatoPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <article className="flex flex-col gap-6 text-base leading-relaxed text-text-secondary">
        <header className="flex flex-col gap-3">
          <h1
            className="text-2xl font-extrabold text-text-primary"
            style={{ letterSpacing: "-0.02em" }}
          >
            Como o Sonar protege o anonimato
          </h1>
          <p>
            O Sonar trata anonimato como uma{" "}
            <strong className="text-text-primary">
              propriedade da arquitetura
            </strong>
            , não como uma promessa de marketing. Em vez de pedir que você
            confie, o código é aberto: qualquer pessoa pode ler o schema do
            banco e os endpoints e conferir que o sistema é honesto. Por isso
            falamos em <strong className="text-text-primary">anonimato
            auditável</strong> — com escopo claro, incluindo os limites.
          </p>
        </header>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            O que acontece quando você responde
          </h2>
          <ol className="flex list-decimal flex-col gap-2 pl-6">
            <li>
              <strong className="text-text-primary">
                Nenhum vínculo é gravado entre você e suas respostas.
              </strong>{" "}
              A tabela de respostas guarda quem foi avaliado, o papel do
              respondente (par, líder, gestor…) e as notas — mas{" "}
              <em>não</em> guarda o seu identificador. O schema simplesmente não
              tem essa coluna.
            </li>
            <li>
              <strong className="text-text-primary">
                Suas respostas passam por uma área temporária.
              </strong>{" "}
              Ao enviar, elas entram num buffer e ficam separadas do registro
              definitivo até o processamento.
            </li>
            <li>
              <strong className="text-text-primary">
                Um processo diário embaralha e agrega.
              </strong>{" "}
              Uma vez por dia, o sistema embaralha as respostas em buffer,
              agrupa as classes com poucos respondentes e grava tudo em lote —
              sem horário preciso, só a data. Isso elimina a ordem de envio e o
              instante como pistas de identificação.
            </li>
          </ol>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Por que não dá para salvar e continuar depois
          </h2>
          <p>
            Justamente porque não associamos a sua conta às respostas. Salvar um
            rascunho exigiria gravar “estas respostas parciais são do
            fulano” — exatamente o vínculo que a arquitetura evita. Então a
            avaliação é respondida{" "}
            <strong className="text-text-primary">em uma única sessão</strong>:
            se você fechar o navegador antes de enviar, o progresso é perdido e
            você precisará responder de novo.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            O que isso protege — e os limites honestos
          </h2>
          <p>
            O modelo mitiga as pistas mais comuns de reidentificação: o vínculo
            direto (não existe no banco), a ordem de submissão e o horário (o
            embaralhamento diário remove ambos), e o tamanho pequeno de grupos
            (classes com poucos respondentes são agrupadas no relatório).
          </p>
          <p>
            O que ele <strong className="text-text-primary">não</strong> resolve
            sozinho: o{" "}
            <strong className="text-text-primary">estilo de escrita</strong> em
            comentários de texto. Frases muito específicas podem identificar
            quem escreveu — por isso comentários são opcionais por padrão, e há
            uma{" "}
            <Link
              href="/docs/comments-risk"
              className="font-medium text-sonar-700 underline underline-offset-2"
            >
              página dedicada ao risco de comentários
            </Link>
            . Anonimato absoluto não existe quando há texto livre; o que
            existe é um sistema desenhado para reduzir o risco e ser auditável.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-text-primary">
            Por que isso é confiável
          </h2>
          <p>
            Anonimato técnico absoluto não existe quando uma única entidade
            controla a infraestrutura. O que torna o Sonar diferente são duas
            camadas: o <strong className="text-text-primary">código aberto</strong>{" "}
            (auditável por qualquer cético — colaborador, cliente ou
            jornalista) e o{" "}
            <strong className="text-text-primary">modelo de operador</strong>: a
            plataforma é operada pela Serraggio como terceira parte, sob
            contrato com cláusula que pune financeiramente qualquer pedido de
            quebra de anonimato. Produto auditável + contrato — não uma promessa
            isolada.
          </p>
        </section>

        <footer className="border-t border-border-subtle pt-5 text-sm">
          <Link
            href="/dashboard"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            ← Voltar
          </Link>
        </footer>
      </article>
    </main>
  );
}
