import { type ReportStatus } from "@/lib/reports/status";

/**
 * Sonar — report-status pill (3 states).
 *
 * Same `color-mix(in oklab, ${token} 12%, transparent)` background
 * pattern as the admin StatusBadge (Colaboradores). Tokens chosen so
 * the spectrum reads as "ainda em andamento → pronto → estruturalmente
 * impossível":
 *
 *   collecting  → text-tertiary  (neutral grey, cycle still open — the
 *                                  report is released only at close)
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
    label: "Em andamento",
    token: "var(--text-tertiary)",
    title:
      "O relatório fica disponível quando o ciclo for encerrado.",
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
