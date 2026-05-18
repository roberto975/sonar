"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { THEME_COOKIE, type Theme } from "./cookie";

/**
 * Persist the user's explicit theme choice.
 *
 * Flow: client toggle calls this → cookie is written → the root
 * layout (a Server Component) is revalidated, re-reads the cookie and
 * re-renders `<html data-theme>`. Because `@theme inline` keeps
 * `var()` in the generated utility classes, the swap is reactive at
 * runtime with no rebuild and no client-side theme manipulation —
 * the new server HTML simply carries the new attribute.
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

  // "layout" scope: re-render the root layout so <html data-theme>
  // reflects the new cookie on the very next render.
  revalidatePath("/", "layout");
}
