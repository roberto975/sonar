import { GITHUB_URL } from "./constants";
import { Reveal } from "./Reveal";
import { SectionShell } from "./SectionShell";

/**
 * "Como funciona" — the trust mechanism in two paragraphs: (1) open
 * source as a moral contract, (2) how a running survey stays
 * verifiable (buffer → shuffle → aggregation, schema hash in
 * production). Copy follows CLAUDE.md §2.2: "anonimato auditável",
 * never an absolute promise.
 */
export function HowItWorks() {
  return (
    <SectionShell
      id="como-funciona"
      title="Como funciona"
      lead="Anonimato técnico absoluto não existe quando uma única entidade controla a infraestrutura. O que existe — e o Sonar entrega — é anonimato que qualquer pessoa consegue auditar."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Reveal>
          <article className="glass-card flex h-full flex-col gap-3 p-7">
            <h3 className="h4 text-text-primary">Código aberto, de verdade</h3>
            <p className="text-base text-text-secondary">
              Todo o código que recebe, embaralha e agrega as respostas é
              público, sob licença AGPL-3.0. Colaborador cético, auditor
              contratado ou jornalista: qualquer um pode clonar o
              repositório, ler o schema do banco e conferir que a tabela de
              respostas simplesmente não tem a coluna que diria quem
              respondeu. Concorrentes pedem confiança; o Sonar mostra o
              código.
            </p>
          </article>
        </Reveal>

        <Reveal delay={120}>
          <article className="glass-card flex h-full flex-col gap-3 p-7">
            <h3 className="h4 text-text-primary">
              Pesquisas verificáveis em produção
            </h3>
            <p className="text-base text-text-secondary">
              Cada resposta entra num buffer temporário e só vira registro
              definitivo no fechamento do ciclo — embaralhada e agregada com
              as dos demais respondentes, sem horário preciso e com um piso
              mínimo de participantes por recorte. E dá pra checar que é
              esse código que está rodando: um endpoint público expõe o hash
              do schema em produção pra comparação com o repositório.
            </p>
          </article>
        </Reveal>
      </div>

      <Reveal>
        <div className="flex flex-wrap items-center gap-4">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-border-default bg-surface-card px-5 py-2.5 text-sm font-medium text-text-primary hover:border-sonar-500"
            style={{
              transition:
                "border-color var(--duration-fast) var(--ease-out-water)",
            }}
          >
            <GitHubIcon />
            Ver o repositório no GitHub
          </a>
          <a
            href="/docs/anonimato"
            className="text-sm font-medium text-sonar-700 underline underline-offset-2"
          >
            Como o anonimato funciona, em detalhe
          </a>
        </div>
      </Reveal>
    </SectionShell>
  );
}

function GitHubIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.34.96.1-.74.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .96-.31 3.15 1.18a10.9 10.9 0 0 1 2.87-.39c.97 0 1.95.13 2.87.39 2.19-1.49 3.15-1.18 3.15-1.18.62 1.59.23 2.76.11 3.05.73.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.77 1.05.77 2.12 0 1.53-.01 2.77-.01 3.15 0 .3.2.67.8.55C20.22 21.38 23.5 17.08 23.5 12 23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}
