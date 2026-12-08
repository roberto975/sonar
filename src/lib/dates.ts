/**
 * Sonar — calendar-date helpers anchored to Brasília (UTC−3).
 *
 * WHY THIS EXISTS: the cycle wizard lets a Brazilian admin pick calendar
 * dates (período avaliado, janela de resposta). The naïve `new Date("YYYY-MM-DD")`
 * parses a date-only string as UTC midnight, which in Brasília is the PREVIOUS
 * day at 21:00. That made an END date close the response window ~27h early —
 * "fim 30/06" actually closed 29/06 21:00 BRT. Real bug, found in the Jobin
 * test cycle (2026-06-30): a collaborator saw zero pending evaluations on the
 * 30th because the window had silently expired.
 *
 * The fix is to interpret AND display every cycle date in Brasília time, with
 * END dates inclusive through the end of the selected day. Because the display
 * formatters are shared, this has to be coherent: parsing and formatting both
 * live here so a date picked as "30/06" is stored, gated, and rendered as
 * 30/06 everywhere.
 *
 * Brazil has had no DST since 2019, so a fixed −03:00 offset is correct today
 * and keeps parsing/formatting in lockstep (an IANA-zone formatter would track
 * DST, a fixed-offset parser would not — divergence we don't want).
 *
 * eslint.config.mjs bars the local-time getters and locale formatters
 * everywhere else, so new screens go through these helpers.
 *
 * TODO(roberto, v1.1): if Sonar ever serves a non-BRT tenant, or Brazil
 * reinstates DST, replace the fixed offset with a per-tenant IANA timezone
 * and Intl-based conversion.
 */

const BRT_OFFSET = "-03:00";
const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;

/** A picked calendar date → the instant at 00:00:00.000 of that day in BRT
 *  (the START of the day). Used for period/window start dates. */
export function parseStartDateBRT(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000${BRT_OFFSET}`);
}

/** A picked calendar date → the LAST instant (23:59:59.999) of that day in
 *  BRT. Used for END dates so the selected day is fully INCLUSIVE: "fim 30/06"
 *  keeps the window open through all of 30/06 in Brasília. The gates
 *  (dashboard BETWEEN, /avaliar, cron `response_window_end <= now()`) then
 *  close exactly at the stroke of midnight ending the selected day. */
export function parseEndDateBRT(ymd: string): Date {
  return new Date(`${ymd}T23:59:59.999${BRT_OFFSET}`);
}

/** DD/MM/YYYY rendered in BRT. Shift by the fixed offset and read UTC parts —
 *  locale- and ICU-timezone-free, so it renders the Brazilian calendar day
 *  even on Vercel's UTC functions. */
export function formatDateBRT(d: Date): string {
  const brt = new Date(d.getTime() - BRT_OFFSET_MS);
  const dd = String(brt.getUTCDate()).padStart(2, "0");
  const mm = String(brt.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = brt.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/** "08/12/2026 às 14:05" in BRT (same fixed-offset math as formatDateBRT).
 *  Used where the minute matters, e.g. the "senha alterada" notice. */
export function formatDateTimeBRT(d: Date): string {
  const brt = new Date(d.getTime() - BRT_OFFSET_MS);
  const hh = String(brt.getUTCHours()).padStart(2, "0");
  const min = String(brt.getUTCMinutes()).padStart(2, "0");
  return `${formatDateBRT(d)} às ${hh}:${min}`;
}

/** "30 de junho de 2026" in BRT. Shift then format in UTC so only the month
 *  NAME comes from the locale (basic pt-BR ICU data), never the timezone. */
export function formatLongDateBRT(d: Date): string {
  const brt = new Date(d.getTime() - BRT_OFFSET_MS);
  return brt.toLocaleDateString("pt-BR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/** A Date → YYYY-MM-DD calendar day in BRT, for <input type="date"> defaults
 *  and min/max bounds. */
export function toDateInputBRT(d: Date): string {
  const brt = new Date(d.getTime() - BRT_OFFSET_MS);
  const y = brt.getUTCFullYear();
  const m = String(brt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(brt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Start of today (00:00 BRT). The retrospective-period check compares the
 *  evaluated-period end against this: the period must already be over. */
export function startOfTodayBRT(): Date {
  return parseStartDateBRT(toDateInputBRT(new Date()));
}

/** Calendar arithmetic on a YYYY-MM-DD day: `days` later (or earlier, if
 *  negative). Done in UTC so no timezone shifts the day. */
export function addDaysYmd(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return shifted.toISOString().slice(0, 10);
}
