"use client";

import { useState } from "react";
import Link from "next/link";

import { Modal } from "@/components/Modal";

/**
 * Comment-writing guidance (Sprint 3): an info icon beside each comment field
 * that opens a modal with the quality guide (behavior → impact → suggestion,
 * board item 5), the anonymity best practices and a one-click "Copiar prompt
 * de normalização" button. The tips + prompt mirror docs/COMMENTS_RISK.md (source
 * of truth) and the /docs/comments-risk page — keep the three in sync.
 *
 * Why this exists (docs/ANONYMITY.md §5.1): comments are where an evaluator can
 * betray themselves stylometrically. The product deliberately does NOT rewrite
 * the text for them (that would put an AI dependency on the critical path and
 * risk distorting the feedback), so it nudges them to normalize it themselves —
 * guidance, not a forced step.
 */

// Mirrors the blockquote on /docs/comments-risk (and COMMENTS_RISK.md §"Prompt
// de normalização"). Copied to the clipboard verbatim so the evaluator can
// paste it into an AI with their draft.
const NORMALIZATION_PROMPT = `Reescreva o texto de feedback abaixo mantendo o conteúdo e o tom respeitoso, mas removendo qualquer marca de estilo pessoal: elimine gírias, bordões, regionalismos e referências a fatos ou episódios específicos que possam identificar quem escreveu. Use linguagem neutra, impessoal e em frases completas. Devolva apenas o texto reescrito.

Texto: [cole seu comentário aqui]`;

export function CommentGuidance() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(NORMALIZATION_PROMPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked (permissions, insecure context). Leave the
      // label unchanged — the prompt is still readable in the blockquote.
      setCopied(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Como escrever um comentário sem se identificar"
        title="Como escrever sem se identificar"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border-default text-[10px] font-semibold leading-none text-text-secondary transition-colors hover:border-sonar-500 hover:text-sonar-500"
      >
        ?
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Comentário anônimo: como escrever"
      >
        <div className="flex flex-col gap-4 text-sm text-text-secondary">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-primary">
              Um comentário útil
            </span>
            <p>
              <strong className="text-text-primary">Comportamento</strong> que
              você observou (como padrão, não um episódio com data) →{" "}
              <strong className="text-text-primary">impacto</strong> dele →{" "}
              <strong className="text-text-primary">sugestão</strong>. Ex.:
              “Costuma avisar dos atrasos só no dia da entrega, o que deixa o
              time sem tempo de replanejar. Avisar assim que perceber o risco
              ajudaria muito.”
            </p>
          </div>

          <p>
            O Sonar não guarda vínculo entre você e o que escreve, mas o{" "}
            <strong className="text-text-primary">estilo de escrita</strong> pode
            entregar a autoria. Para um comentário útil e anônimo:
          </p>

          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>
              <strong className="text-text-primary">Normalize com uma IA</strong>{" "}
              — use o prompt abaixo (ChatGPT, Claude…).
            </li>
            <li>
              <strong className="text-text-primary">
                Foque no comportamento, de forma geral
              </strong>{" "}
              — evite episódios específicos.
            </li>
            <li>
              <strong className="text-text-primary">
                Evite bordões, gírias e regionalismos.
              </strong>
            </li>
            <li>
              <strong className="text-text-primary">
                Evite fatos que só você viveu
              </strong>{" "}
              (datas, projetos pontuais).
            </li>
          </ul>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-text-primary">
              Prompt de normalização
            </span>
            <blockquote className="whitespace-pre-line rounded-[var(--radius-md)] border border-border-subtle bg-surface-shallow px-4 py-3 text-sm text-text-secondary">
              {NORMALIZATION_PROMPT}
            </blockquote>
            <button
              type="button"
              onClick={copyPrompt}
              className="self-start rounded-[var(--radius-md)] bg-sonar-500 px-3 py-1.5 text-sm font-medium text-text-on-accent hover:bg-sonar-700"
              style={{
                transition:
                  "background-color var(--duration-fast) var(--ease-out-water)",
              }}
            >
              {copied ? "Copiado!" : "Copiar prompt de normalização"}
            </button>
          </div>

          <Link
            href="/docs/comments-risk"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-sonar-700 underline underline-offset-2"
          >
            Guia completo →
          </Link>
        </div>
      </Modal>
    </>
  );
}
