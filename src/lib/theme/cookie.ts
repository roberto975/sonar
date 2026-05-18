import { cookies } from "next/headers";

/**
 * Persistent theme: the user's explicit light/dark choice, stored in
 * a cookie and read server-side so `<html data-theme>` is correct on
 * the first paint (no flash, no client theme flip).
 *
 * Three states:
 *   - "light" / "dark": explicit user choice — wins over the OS.
 *   - absent (null here): no choice yet — `globals.css` lets
 *     `@media (prefers-color-scheme)` resolve it. We deliberately do
 *     NOT default to a value here, so the OS preference keeps working
 *     until the user opts in. See globals.css lines 110-122 for the
 *     CSS side of this contract.
 *
 * Not httpOnly: the client reads it to render the toggle in the
 * correct state without a round-trip. It carries no secret — only a
 * UI preference — so client readability is fine.
 */
export const THEME_COOKIE = "sonar_theme";

export type Theme = "light" | "dark";

export async function getThemeCookie(): Promise<Theme | null> {
  const store = await cookies();
  const value = store.get(THEME_COOKIE)?.value;
  return value === "light" || value === "dark" ? value : null;
}
