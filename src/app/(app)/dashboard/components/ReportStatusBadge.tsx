import { type ReportStatus } from "@/lib/reports/status";

/**
 * Sonar — report-status pill (4 states).
 *
 * Same `color-mix(in oklab, ${token} 12%, transparent)` background
 * pattern as the admin StatusBadge (Colaboradores). Tokens chosen so
 * the spectrum reads as "ainda nada → quase lá → pronto → estrutural-
 * mente impossível":
 *
 *   collecting  → text-tertiary  (neutral grey, no signal yet)
 *   partial     → color-info     (info blue, viewable but not final)
 *   available   → color-success  (green, PDF unlocked)
 *   unavailable → color-warning  (amber, NOT danger — the quorum
 *                                  failure isn't an error, it's a
 *                                  structural limit honored by design)
 */
interface ReportStatusBadgeProps {
  status: ReportStatus;
}

const STYLES: Record<
  ReportStatus,
  { label: string; token: string; title: string }
> = {
  collecting: {
    label: "Em coleta",
    token: "var(--text-tertiary)",
    title:
      "Aguardando respondentes suficientes para liberar o relatório (mínimo 3).",
  },
  partial: {
    label: "Resultado parcial disponível",
    token: "var(--color-info)",
    title:
      "Já é possível visualizar o relatório parcial. PDF fica disponível quando o ciclo encerrar.",
  },
  available: {
    label: "Relatório disponível",
    token: "var(--color-success)",
    title: "Ciclo encerrado. Relatório pronto, com export em PDF habilitado.",
  },
  unavailable: {
    label: "Quórum insuficiente",
    token: "var(--color-warning)",
    title:
      "O ciclo encerrou sem o número mínimo de respondentes. Sem relatório por design.",
  },
};

export default function ReportStatusBadge({ status }: ReportStatusBadgeProps) {
  const style = STYLES[status];
  return (
    <span
      className="inline-flex items-center rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium"
      style={{
        color: style.token,
        backgroundColor: `color-mix(in oklab, ${style.token} 12%, transparent)`,
      }}
      title={style.title}
    >
      {style.label}
    </span>
  );
}
