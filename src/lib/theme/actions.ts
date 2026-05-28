"use server";

import { cookies } from "next/headers";

import { THEME_COOKIE, type Theme } from "./cookie";

/**
 * Persist the user's explicit theme choice.
 *
 * Flow: client toggle mutates `<html data-theme>` directly for an
 * instant visual swap, then fires this action to write the cookie so
 * the choice survives a refresh / new tab / future session. No
 * `revalidatePath` — the DOM is already correct in the current page,
 * and the next full navigation will re-render the root layout from
 * the updated cookie naturally. Calling `revalidatePath("/", "layout")`
 * here would force a full layout re-render (network + RSC payload)
 * for zero visible effect, which was what made the toggle feel slow.
 *
 * The argument is validated against the literal union before it
 * touches the cookie: this is a server action (a public endpoint),
 * so the input is untrusted even though our own UI only ever sends
 * "light" or "dark".
 */
export async function setThemeAction(theme: Theme): Promise<void> {
  if (theme !== "light" && theme !== "dark") {
    throw new Error(`setThemeAction: invalid theme '${String(theme)}'`);
  }

  const store = await cookies();
  store.set(THEME_COOKIE, theme, {
    httpOnly: false, // UI preference, not a secret — client reads it
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365, // 1 year
    path: "/",
  });
}
