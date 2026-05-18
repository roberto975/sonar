"use server";

import { signOut } from "@/auth";

/**
 * Sign-out server action.
 *
 * Invoked from the user menu in the top bar via a plain
 * `<form action={signOutAction}>` — no `next-auth/react`, no
 * `<SessionProvider>`. That mirrors the rest of the stack: Auth.js
 * v5 + JWT + server-first, same shape as `loginAction`
 * (src/app/(auth)/login/actions.ts).
 *
 * `signOut({ redirectTo: "/login" })` clears the session cookie and
 * issues the redirect server-side, so logout works with JavaScript
 * disabled and there is no flash of authenticated chrome before the
 * navigation.
 */
export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
