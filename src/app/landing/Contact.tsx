import { ContactForm } from "./ContactForm";
import { Reveal } from "./Reveal";
import { SectionShell } from "./SectionShell";

/**
 * "Contato" — the call to action. Left column sets expectations
 * (what happens after submitting); right column is the form. The
 * submission lands como notificação interna no e-mail do operador
 * (src/app/landing/actions.ts).
 */
export function Contact() {
  return (
    <SectionShell
      id="contato"
      title="Quero na minha empresa"
      lead="Preencha os dados e retornamos por e-mail. Sem demo agendada à força, sem follow-up infinito."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Reveal>
          <div className="flex flex-col gap-4 text-base text-text-secondary">
            <p>
              Conta pra gente o tamanho do time e quem cuida do assunto aí
              dentro. A gente responde explicando os próximos passos: o
              contrato de operação independente, o onboarding dos
              colaboradores e a configuração do primeiro ciclo.
            </p>
            <p>
              Se preferir começar pelo ceticismo —{" "}
              <a
                href="/docs/anonimato"
                className="font-medium text-sonar-700 underline underline-offset-2"
              >
                leia primeiro como o anonimato funciona
              </a>
              . É o caminho que a gente mais respeita.
            </p>
          </div>
        </Reveal>

        <Reveal delay={120}>
          <div className="glass-card p-8">
            <ContactForm />
          </div>
        </Reveal>
      </div>
    </SectionShell>
  );
}
