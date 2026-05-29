/**
 * Sonar — dashboard greeting block.
 *
 * Mirrors the heading treatment of /admin (h1 26-28px, -0.02em
 * tracking, text-text-primary) so the member experience feels
 * continuous with the admin one. Tone is intentionally calm — this
 * isn't a marketing surface, it's the entry point a user lands on
 * when they're about to fill out a 360 review.
 */
interface GreetingProps {
  firstName: string;
}

export default function Greeting({ firstName }: GreetingProps) {
  const display = firstName || "colaborador";
  return (
    <header>
      <h1
        className="text-2xl font-extrabold text-text-primary"
        style={{ letterSpacing: "-0.02em" }}
      >
        Olá, {display}.
      </h1>
      <p className="mt-2 text-base text-text-secondary">
        Aqui você acompanha suas avaliações e seus relatórios.
      </p>
    </header>
  );
}
