import Link from "next/link";

import { GITHUB_URL } from "./constants";

/**
 * "Sobre" bar — legal identity + the two links that matter for trust
 * (the anonymity explainer and the repository).
 */
// TODO(roberto, pré-launch): preencher o CNPJ real da Serraggio. Com
// null o rótulo simplesmente não renderiza — nunca publicar um CNPJ
// inventado.
const SERRAGGIO_CNPJ: string | null = null;

export function LandingFooter() {
  return (
    <footer
      id="sobre"
      className="border-t border-border-subtle bg-surface-card px-6 py-12"
    >
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-10 md:grid-cols-3">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3 text-text-primary">
            <svg
              className="logo-mark text-sonar-500"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
            >
              <circle className="lr" cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="1" opacity="0.25" style={{ "--o": 0.25 } as React.CSSProperties} />
              <circle className="lr" cx="16" cy="16" r="9" stroke="currentColor" strokeWidth="1.25" opacity="0.5" style={{ "--o": 0.5 } as React.CSSProperties} />
              <circle className="lr" cx="16" cy="16" r="5" stroke="currentColor" strokeWidth="1.5" opacity="0.85" style={{ "--o": 0.85 } as React.CSSProperties} />
              <circle cx="16" cy="16" r="2.2" fill="currentColor" />
            </svg>
            <span className="wordmark">Sonar</span>
          </div>
          <p className="text-sm text-text-secondary">
            Avaliação 360 com anonimato auditável.
          </p>
        </div>

        <div className="flex flex-col gap-1.5 text-sm text-text-secondary">
          <span className="caption">Sobre</span>
          <span className="text-text-primary">
            Serraggio Consultoria e Serviços Ltda
          </span>
          {SERRAGGIO_CNPJ && <span>CNPJ {SERRAGGIO_CNPJ}</span>}
          <span>Caxias do Sul, RS — Brasil</span>
        </div>

        <div className="flex flex-col gap-1.5 text-sm">
          <span className="caption">Confiança</span>
          <a
            href="/docs/anonimato"
            className="text-text-secondary transition-colors hover:text-text-primary"
          >
            Como o anonimato funciona
          </a>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-text-secondary transition-colors hover:text-text-primary"
          >
            Código-fonte no GitHub
          </a>
          <Link
            href="/login"
            className="text-text-secondary transition-colors hover:text-text-primary"
          >
            Entrar no Sonar
          </Link>
        </div>
      </div>

      <div className="mx-auto mt-10 max-w-5xl border-t border-border-subtle pt-6">
        <p className="text-xs text-text-tertiary">
          © {new Date().getFullYear()} Serraggio Consultoria e Serviços
          Ltda. Código sob licença AGPL-3.0.
        </p>
      </div>
    </footer>
  );
}
