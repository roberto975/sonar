/**
 * Sonar — a cycle whose response window ended but that is still `active`
 * (docs/PRODUCT.md §3.10, "Aguardando encerramento").
 *
 * Nothing closes a cycle at the deadline itself: the daily cron does it
 * (cycle_run_daily, `response_window_end <= now()`), right after midnight in
 * Brasília, or the admin's "Encerrar ciclo" does it earlier. In between,
 * nobody can answer (the /avaliar gate checks the window) and there is no
 * report yet. Since a window ends at 23:59:59 BRT, an admin who sees this
 * state during the day is looking at a cron that did not run, and the admin
 * screens say so and point at the close button.
 *
 * Same comparison as cycle_run_daily, so the screens and the cron agree on
 * which cycles are due.
 */
export function isAwaitingClose(
  cycle: { status: string; responseWindowEnd: Date },
  now: Date,
): boolean {
  return (
    cycle.status === "active" &&
    cycle.responseWindowEnd.getTime() <= now.getTime()
  );
}
