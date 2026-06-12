import { Reveal } from "./Reveal";
import { SectionShell } from "./SectionShell";

/**
 * "Feito para empresas e colaboradores" — the core problem/solution
 * statement. The framing comes straight from CLAUDE.md §1 e docs/
 * ANONYMITY.md: when the evaluated company operates the survey,
 * respondents (rightly) distrust the anonymity and soften answers;
 * the fix is structural, not promissory — a third-party operator
 * under contract + an architecture anyone can audit.
 */
export function ForCompanies() {
  return (
    <SectionShell
      id="para-quem"
      title="Feito para empresas e colaboradores"
      lead="Uma avaliação 360 só vale o quanto as pessoas acreditam nela. O Sonar foi desenhado pra que dê pra acreditar — dos dois lados."
    >
      <Reveal>
        <p className="max-w-3xl text-base text-text-secondary">
          O cerne do problema: quando a própria empresa constrói ou opera a
          ferramenta de avaliação, quem responde sabe que o empregador tem
          acesso à infraestrutura — e modula a resposta. O resultado é
          feedback educado, enviesado e inútil. A solução do Sonar é
          estrutural: a plataforma é operada pela{" "}
          <strong className="text-text-primary">
            Serraggio, uma terceira parte independente
          </strong>
          , sob contrato com cláusula penal que pune financeiramente
          qualquer pedido de quebra de anonimato — e com o código aberto pra
          qualquer um conferir que a promessa está implementada de verdade.
        </p>
      </Reveal>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Reveal>
          <article className="glass-card flex h-full flex-col gap-3 p-7">
            <h3 className="h4 text-text-primary">Para colaboradores</h3>
            <p className="text-base text-text-secondary">
              Suas respostas não têm o seu nome — o banco não tem essa
              coluna. Elas são embaralhadas com as dos demais e só aparecem
              agregadas, com um mínimo de respondentes por recorte. Você não
              precisa confiar em ninguém: pode ler o código, ou pedir pra
              alguém de sua confiança ler.
            </p>
          </article>
        </Reveal>

        <Reveal delay={120}>
          <article className="glass-card flex h-full flex-col gap-3 p-7">
            <h3 className="h4 text-text-primary">Para empresas</h3>
            <p className="text-base text-text-secondary">
              Feedback que as pessoas acreditam ser anônimo é feedback que
              chega inteiro — e é esse que desenvolve gente. A empresa
              recebe relatórios agregados por avaliado, exporta PDF e Excel,
              e nunca recebe o que não deveria existir: a resposta
              individual de alguém identificável.
            </p>
          </article>
        </Reveal>
      </div>
    </SectionShell>
  );
}
