"use server";

import { AuthError } from "next-auth";

import { signIn } from "@/auth";

/**
 * Login form server action.
 *
 * Used via React 19's `useActionState` from the page. Returns a
 * tagged state object instead of calling `redirect()`; the client
 * uses the result to fire the success/danger pulse on the Sonar
 * canvas and then navigates via `router.push` / `router.replace`.
 * Keeping the navigation client-side is what lets us play the
 * visual response BEFORE the next route mounts.
 *
 * The M0007 contract is preserved: all credential-mismatch modes
 * (missing field, invalid email shape, wrong password, user not
 * found, signIn throwing AuthError, signIn returning `{ error }`)
 * collapse into the single `{ status: "error", reason:
 * "invalid_credentials" }` response. `user_inactive` and
 * `company_suspended` reach `/login` via the proxy / admin layout
 * redirect with `?error=`, not through this action.
 */

export type LoginActionState =
  | { status: "idle" }
  | { status: "success"; redirectTo: string }
  | { status: "error"; reason: "invalid_credentials" };

export async function loginAction(
  _previousState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const email = formData.get("email");
  const password = formData.get("password");
  const from = formData.get("from");

  if (typeof email !== "string" || typeof password !== "string") {
    return { status: "error", reason: "invalid_credentials" };
  }

  // Email: trim + lowercase. Mobile keyboards frequently append a
  // trailing space on copy/paste, and the users table has a CHECK
  // constraint (email = lower(email)) that find_user_for_login
  // mirrors with lower(p_email). Without normalization here a
  // typo-clean user sees "invalid credentials" with no clue why.
  // Password: NOT normalized. Leading/trailing spaces can be
  // intentional and bcrypt compares byte-for-byte; touching it
  // would silently lock out users who chose those passwords.
  const cleanEmail = email.trim().toLowerCase();

  try {
    const result = await signIn("credentials", {
      email: cleanEmail,
      password,
      redirect: false,
    });

    // Defensive: handle both possible failure shapes — older
    // NextAuth versions return `{ error }` on credential mismatch
    // instead of throwing. Either path collapses to the same
    // generic error response.
    if (
      result &&
      typeof result === "object" &&
      "error" in result &&
      result.error
    ) {
      return { status: "error", reason: "invalid_credentials" };
    }
  } catch (error) {
    if (error instanceof AuthError) {
      return { status: "error", reason: "invalid_credentials" };
    }
    // Anything else (DB outage, programming error) propagates so
    // we don't bury real bugs behind the generic message.
    throw error;
  }

  // Open-redirect guard. `from.startsWith("/")` alone passes
  // protocol-relative URLs like "//evil.com" which browsers
  // resolve off-site after a 302; the extra `!from.startsWith("//")`
  // check closes that hole. Falls back to /dashboard otherwise.
  const safeFrom =
    typeof from === "string" &&
    from.startsWith("/") &&
    !from.startsWith("//")
      ? from
      : "/dashboard";

  return { status: "success", redirectTo: safeFrom };
}
