import type { MemberStatus } from "../queries";

/**
 * Status pill derived from (is_active, onboarding_completed) in
 * actions.ts:
 *   - active:   is_active && onboarded            — verde
 *   - pending:  is_active && !onboarded           — cinza (aguardando onboarding)
 *   - inactive: !is_active                        — laranja/âmbar (desativado)
 *
 * Colors are color-mix over design-system tokens (same banner
 * pattern as the login error), so the pill tracks the data-theme
 * swap. `title` gives the auditor/admin the why on hover.
 */
const STYLES: Record<
  MemberStatus,
  { label: string; token: string; title: string }
> = {
  active: {
    label: "Ativo",
    token: "var(--color-success)",
    title: "Onboarding concluído; pode entrar e responder.",
  },
  pending: {
    label: "Pendente onboarding",
    token: "var(--text-tertiary)",
    title:
      "Aguardando o funcionário concluir o onboarding. Use 'Reenviar onboarding' se ele não recebeu o e-mail.",
  },
  inactive: {
    label: "Inativo",
    token: "var(--color-warning)",
    title: "Funcionário desativado. Não conta para o limite de usuários.",
  },
};

export function StatusBadge({ status }: { status: MemberStatus }) {
  const s = STYLES[status];
  return (
    <span
      title={s.title}
      className="inline-block whitespace-nowrap rounded-[var(--radius-sm)] border px-2 py-0.5"
      style={{
        fontSize: "var(--text-xs)",
        color: s.token,
        background: `color-mix(in oklab, ${s.token} 12%, transparent)`,
        borderColor: `color-mix(in oklab, ${s.token} 28%, transparent)`,
      }}
    >
      {s.label}
    </span>
  );
}
