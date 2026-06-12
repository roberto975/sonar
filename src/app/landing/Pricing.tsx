import { GITHUB_URL } from "./constants";
import { AnchorLink } from "./AnchorLink";
import { Reveal } from "./Reveal";
import { SectionShell } from "./SectionShell";

/**
 * "Preços" — two honest options. Self-hosting is genuinely free
 * (AGPL) with the genuinely true caveat: anonimato percebido depende
 * de quem opera — a empresa avaliada operando a própria instância
 * enfraquece exatamente a garantia que faz o 360 funcionar. The
 * managed plan is per-user pricing on the users the company
 * registers in the system.
 */
export function Pricing() {
  return (
    <SectionShell
      id="precos"
      title="Preços"
      lead="O código é o mesmo nos dois caminhos. A diferença é quem opera — e é aí que mora a confiança dos respondentes."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Reveal>
          <article className="glass-card flex h-full flex-col gap-5 p-8">
            <header className="flex flex-col gap-1">
              <h3 className="h4 text-text-primary">Self-hosting</h3>
              <p className="text-sm text-text-secondary">
                Pra quem quer auditar, estudar ou operar por conta própria.
              </p>
            </header>
            <p className="flex items-baseline gap-2">
              <span className="text-4xl font-bold text-text-primary">
                Gratuito
              </span>
              <span className="text-sm text-text-tertiary">AGPL-3.0</span>
            </p>
            <FeatureList
              items={[
                "Código completo, sem versão capada",
                "Sem limite de usuários ou ciclos",
                "Você roda na sua própria infraestrutura",
                "Atualizações públicas no repositório",
              ]}
            />
            <p className="text-xs text-text-tertiary">
              Vale o aviso honesto: se a empresa avaliada operar a própria
              instância, os respondentes voltam a depender de confiança — a
              operação por terceiro é parte do modelo de anonimato.
            </p>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-auto inline-flex items-center justify-center rounded-[var(--radius-md)] border border-border-default bg-surface-card px-5 font-medium text-text-primary hover:border-sonar-500"
              style={{
                height: "var(--btn-lg-height)",
                transition:
                  "border-color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              Clonar no GitHub
            </a>
          </article>
        </Reveal>

        <Reveal delay={120}>
          <article
            className="glass-card relative flex h-full flex-col gap-5 p-8"
            style={{
              borderColor:
                "color-mix(in oklab, var(--sonar-500) 45%, transparent)",
              boxShadow:
                "0 0 0 1px color-mix(in oklab, var(--sonar-500) 35%, transparent), var(--shadow-md)",
            }}
          >
            <span
              className="absolute -top-3 left-8 rounded-full px-3 py-1 text-xs font-semibold"
              style={{
                background: "var(--sonar-500)",
                color: "var(--text-on-accent)",
              }}
            >
              Recomendado
            </span>
            <header className="flex flex-col gap-1">
              <h3 className="h4 text-text-primary">Sonar gerenciado</h3>
              <p className="text-sm text-text-secondary">
                A Serraggio opera como terceira parte independente — o
                arranjo que faz os respondentes acreditarem no anonimato.
              </p>
            </header>
            <p className="flex items-baseline gap-2">
              <span className="text-4xl font-bold text-text-primary">
                R$ 6,99
              </span>
              <span className="text-sm text-text-tertiary">
                por usuário / mês
              </span>
            </p>
            <FeatureList
              items={[
                "Operação por terceiro independente, sob contrato com cláusula anticorrupção",
                "Hospedagem, backups e atualizações inclusos",
                "Trilha de auditoria externa e imutável",
                "E-mails de convite, lembrete e resultados",
                "Relatórios com PDF e Excel para o RH",
                "Sem piso de usuários — pague pelo time que tem",
              ]}
            />
            <AnchorLink
              href="#contato"
              className="mt-auto inline-flex items-center justify-center rounded-[var(--radius-md)] bg-sonar-500 px-5 font-medium text-text-on-accent hover:bg-sonar-700"
              style={{
                height: "var(--btn-lg-height)",
                transition:
                  "background-color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              Falar com a gente
            </AnchorLink>
          </article>
        </Reveal>
      </div>
    </SectionShell>
  );
}

function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5 text-sm text-text-secondary">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--sonar-500)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="mt-0.5 flex-shrink-0"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
          {item}
        </li>
      ))}
    </ul>
  );
}
