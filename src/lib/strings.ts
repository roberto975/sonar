/**
 * Shared string helpers.
 *
 * `truncateWithEllipsis` keeps table cells from blowing the layout
 * width: the visible value is capped, the full value is exposed via
 * a native `title` tooltip by the caller. Uses the single Unicode
 * ellipsis (U+2026), not "..." — one glyph, visually cleaner.
 * Null/undefined/empty → "—" (the em-dash placeholder used across
 * the admin tables for "absent").
 */
export function truncateWithEllipsis(
  text: string | null | undefined,
  maxChars = 15,
): string {
  if (!text) return "—";
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + "…";
}
