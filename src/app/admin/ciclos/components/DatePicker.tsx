"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { toDateInputBRT } from "@/lib/dates";

/**
 * Custom date picker. Native `<input type="date">` couldn't be themed
 * — the calendar icon is OS-rendered black and the popover ignores
 * our color tokens entirely. This component wraps a hidden input
 * (so FormData submission still works) and renders a themed calendar
 * popover with the glass surface tokens used by the admin top bar.
 *
 * Value format is `yyyy-mm-dd` to stay compatible with the previous
 * `<input type="date">` and the Zod schema on the server.
 */
export function DatePicker({
  name,
  defaultValue,
  required,
  min,
  max,
  ariaLabel,
  disabled,
  disabledHint,
  onChange,
}: {
  name: string;
  defaultValue?: string;
  required?: boolean;
  min?: string;
  max?: string;
  ariaLabel?: string;
  disabled?: boolean;
  disabledHint?: string;
  /** Told the picked day (yyyy-mm-dd), for a form that derives another
   *  value from it. The picker still owns its value. */
  onChange?: (value: string) => void;
}) {
  const initial = parseYMD(defaultValue ?? "");
  const [value, setValue] = useState<DateParts | null>(initial);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ year: number; month: number }>(() => {
    const seed = initial ?? todayParts();
    return { year: seed.year, month: seed.month };
  });

  const wrapperRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const valueString = value ? toYMD(value) : "";
  const displayString = value ? formatHuman(value) : "Selecionar data";

  const goPrev = useCallback(() => {
    setView((v) => {
      const m = v.month - 1;
      if (m < 0) return { year: v.year - 1, month: 11 };
      return { year: v.year, month: m };
    });
  }, []);
  const goNext = useCallback(() => {
    setView((v) => {
      const m = v.month + 1;
      if (m > 11) return { year: v.year + 1, month: 0 };
      return { year: v.year, month: m };
    });
  }, []);

  const minParts = useMemo(() => parseYMD(min ?? ""), [min]);
  const maxParts = useMemo(() => parseYMD(max ?? ""), [max]);

  function selectDay(year: number, month: number, day: number) {
    const picked = { year, month, day };
    if (minParts && compareParts(picked, minParts) < 0) return;
    if (maxParts && compareParts(picked, maxParts) > 0) return;
    setValue(picked);
    setOpen(false);
    onChange?.(toYMD(picked));
  }

  return (
    <div ref={wrapperRef} className="relative">
      <input type="hidden" name={name} value={valueString} required={required} />
      <button
        type="button"
        onClick={() => !disabled && setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup={disabled ? undefined : "dialog"}
        aria-expanded={disabled ? undefined : open}
        aria-controls={disabled ? undefined : popoverId}
        aria-label={ariaLabel ?? "Selecionar data"}
        title={disabled ? disabledHint : undefined}
        className={
          disabled
            ? "flex w-full cursor-not-allowed items-center justify-between gap-2 rounded-[var(--radius-md)] border border-dashed border-border-default bg-surface-shallow text-sm text-text-secondary"
            : "flex w-full items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary hover:border-sonar-500 focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)]"
        }
        style={{
          padding: "var(--input-py) var(--input-px)",
          transition:
            "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
        }}
      >
        <span className={value ? "" : "text-text-secondary"}>
          {displayString}
        </span>
        {disabled ? <LockIcon /> : <CalendarIcon />}
      </button>

      {open && !disabled && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Calendário"
          className="absolute left-0 z-50 mt-2 overflow-hidden rounded-[var(--radius-md)] border border-border-subtle p-2 shadow-xl"
          style={{
            background: "var(--surface-translucent)",
            backdropFilter: "saturate(140%) blur(14px)",
            WebkitBackdropFilter: "saturate(140%) blur(14px)",
            width: "220px",
          }}
        >
          <CalendarHeader
            year={view.year}
            month={view.month}
            onPrev={goPrev}
            onNext={goNext}
          />
          <CalendarGrid
            year={view.year}
            month={view.month}
            selected={value}
            today={todayParts()}
            min={minParts}
            max={maxParts}
            onPick={selectDay}
          />
        </div>
      )}
    </div>
  );
}

type DateParts = { year: number; month: number; day: number };

function parseYMD(s: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  return {
    year: Number(m[1]),
    month: Number(m[2]) - 1,
    day: Number(m[3]),
  };
}

function toYMD(p: DateParts): string {
  return `${p.year}-${pad2(p.month + 1)}-${pad2(p.day)}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Today in Brasília, the same day the wizard's min/max bounds use
 *  (Step1Basics), whatever the browser's timezone. */
function todayParts(): DateParts {
  // toDateInputBRT always returns YYYY-MM-DD, so the parse cannot fail.
  return parseYMD(toDateInputBRT(new Date()))!;
}

function compareParts(a: DateParts, b: DateParts): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function sameParts(a: DateParts | null, b: DateParts | null): boolean {
  if (!a || !b) return false;
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

const MONTHS_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const SHORT_MONTHS_PT = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

const WEEKDAYS_PT = ["D", "S", "T", "Q", "Q", "S", "S"];

function formatHuman(p: DateParts): string {
  return `${pad2(p.day)} ${SHORT_MONTHS_PT[p.month]} ${p.year}`;
}

function CalendarHeader({
  year,
  month,
  onPrev,
  onNext,
}: {
  year: number;
  month: number;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <div className="mb-1 flex items-center justify-between">
      <button
        type="button"
        onClick={onPrev}
        aria-label="Mês anterior"
        className="rounded-[var(--radius-sm)] p-0.5 text-text-secondary hover:bg-surface-card hover:text-text-primary"
      >
        <ChevronIcon dir="left" />
      </button>
      <span className="text-xs font-medium text-text-primary">
        {MONTHS_PT[month]} {year}
      </span>
      <button
        type="button"
        onClick={onNext}
        aria-label="Próximo mês"
        className="rounded-[var(--radius-sm)] p-0.5 text-text-secondary hover:bg-surface-card hover:text-text-primary"
      >
        <ChevronIcon dir="right" />
      </button>
    </div>
  );
}

function CalendarGrid({
  year,
  month,
  selected,
  today,
  min,
  max,
  onPick,
}: {
  year: number;
  month: number;
  selected: DateParts | null;
  today: DateParts;
  min: DateParts | null;
  max: DateParts | null;
  onPick: (year: number, month: number, day: number) => void;
}) {
  // Calendar arithmetic on a UTC date: no timezone can shift the day.
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const cells: ({ day: number } | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push({ day: d });
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div className="grid grid-cols-7 gap-0.5">
      {WEEKDAYS_PT.map((w, i) => (
        <div
          key={i}
          className="py-0.5 text-center text-[9px] font-medium uppercase tracking-wide text-text-secondary"
        >
          {w}
        </div>
      ))}
      {cells.map((cell, i) => {
        if (!cell) return <div key={i} />;
        const parts: DateParts = { year, month, day: cell.day };
        const isSelected = sameParts(parts, selected);
        const isToday = sameParts(parts, today);
        const disabled =
          (min !== null && compareParts(parts, min) < 0) ||
          (max !== null && compareParts(parts, max) > 0);
        return (
          <button
            key={i}
            type="button"
            disabled={disabled}
            onClick={() => onPick(year, month, cell.day)}
            className="aspect-square rounded-[var(--radius-sm)] text-[11px] disabled:cursor-not-allowed disabled:opacity-30"
            style={{
              background: isSelected ? "var(--sonar-500)" : "transparent",
              color: isSelected
                ? "var(--text-on-accent)"
                : isToday
                  ? "var(--sonar-500)"
                  : "var(--text-primary)",
              fontWeight: isSelected || isToday ? 600 : 400,
              border:
                !isSelected && isToday
                  ? "1px solid color-mix(in oklab, var(--sonar-500) 40%, transparent)"
                  : "1px solid transparent",
              transition:
                "background-color var(--duration-fast) var(--ease-out-water)",
            }}
            onMouseEnter={(e) => {
              if (!isSelected && !disabled) {
                e.currentTarget.style.background =
                  "color-mix(in oklab, var(--sonar-500) 14%, transparent)";
              }
            }}
            onMouseLeave={(e) => {
              if (!isSelected) e.currentTarget.style.background = "transparent";
            }}
          >
            {cell.day}
          </button>
        );
      })}
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--sonar-500)"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function ChevronIcon({ dir }: { dir: "left" | "right" }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ transform: dir === "left" ? "rotate(180deg)" : undefined }}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
