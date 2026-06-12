import { ContactForm } from "./ContactForm";
import { Reveal } from "./Reveal";

/**
 * "Contato" — the call to action. Unlike the other sections this one
 * does NOT use SectionShell: the heading belongs INSIDE the left
 * column, side by side with the form card (Roberto, 2026-06-12 — a
 * detached header above the two columns read as a separate section).
 * Left: title + expectations. Right: the form. The submission lands
 * como notificação interna no e-mail do operador (actions.ts).
 */
export function Contact() {
  return (
    <section id="contato" className="scroll-mt-24 px-6 py-20">
      <div className="mx-auto grid max-w-5xl grid-cols-1 items-start gap-10 lg:grid-cols-2">
        <Reveal>
          <div className="flex flex-col gap-4">
            <h2 className="h2 text-text-primary">Quero na minha empresa</h2>
            <p className="text-base text-text-secondary">
              Preencha os dados e retornamos por e-mail. Sem demo agendada à
              força, sem follow-up infinito.
            </p>
            <p className="text-base text-text-secondary">
              Conta pra gente o tamanho do time e quem cuida do assunto aí
              dentro. A gente responde explicando os próximos passos: o
              contrato de operação independente, o onboarding dos
              colaboradores e a configuração do primeiro ciclo.
            </p>
            <p className="text-base text-text-secondary">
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
    </section>
  );
}
