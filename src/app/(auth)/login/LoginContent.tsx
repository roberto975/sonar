"use client";

/**
 * Sonar — /login form + reactive pulse driver (client half).
 *
 * Brand identity (wordmark + tagline) lives in
 * `src/app/(auth)/layout.tsx` on the left half of the split-screen
 * surface. This file is the right half: the form, the conditional
 * error banner, AND the orchestration of pulse responses on the
 * canvas based on submission outcome. The Server Component that
 * gates authenticated users away from /login and wraps this in
 * Suspense is `page.tsx`.
 *
 * Why client component? React 19's `useActionState` and the
 * `useEffect`-driven pulse triggers both need to run on the
 * client; `useSearchParams` / `useRouter` from `next/navigation`
 * are also client-only. The cost is small — login screens are
 * not perf-critical — and the orchestration logic is hard to
 * express otherwise.
 *
 * Submission flow:
 *
 *   1. User clicks submit. `useFormStatus` flips `pending` true;
 *      `SubmitButton` shows the sonar spinner.
 *   2. `loginAction` runs server-side: signs in via NextAuth,
 *      returns a tagged state — success with redirect target, or
 *      error with `invalid_credentials`.
 *   3. The `useEffect` below sees the state change:
 *        - success: fires green pulse via `useSonar().emitPulse`,
 *          then `router.push(redirectTo)`.
 *        - error: fires red pulse, then `router.replace` updates
 *          the URL to `?error=...` so a refresh preserves the
 *          message.
 *   4. The `firedFor` ref dedupes — if state and URL change
 *      together (which they do after `router.replace`), the
 *      effect runs again but the key is the same and the pulse
 *      does not double-fire.
 *
 * Mid-session redirects from the proxy / admin layout
 * (`?error=user_inactive` or `?error=company_suspended`) land
 * here with `urlError` set but no action state. The same effect
 * fires a danger pulse on first mount and renders the message.
 *
 * Typography utilities (`text-sm`, `text-base`, …) resolve to our
 * design-system tokens because `@theme inline` in globals.css binds
 * `--text-*` to the same values — so this file uses utilities, not
 * `style={{ fontSize: ... }}`.
 */

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { useSonar } from "@/components/SonarCanvas";

import { loginAction, type LoginActionState } from "./actions";
import { SubmitButton } from "./SubmitButton";

/**
 * Map of `?error=` reason flags to user-facing messages. Anything
 * not in this map renders no message (defensive — an attacker can
 * put any string in the query, we only display known reasons).
 *
 * `invalid_credentials` stays generic per the M0007 contract;
 * `user_inactive` and `company_suspended` name where to seek
 * resolution.
 */
const ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: "E-mail ou senha incorretos.",
  rate_limited:
    "Muitas tentativas em sequência. Aguarde um minuto e tente novamente.",
  user_inactive:
    "Sua conta foi desativada. Entre em contato com seu administrador.",
  company_suspended:
    "Acesso administrativo suspenso. Entre em contato com o suporte do sistema.",
};

const INITIAL_STATE: LoginActionState = { status: "idle" };

// useSearchParams() and useRouter() bail out of static prerender;
// Next 15+ requires them under an explicit Suspense boundary so the
// build can isolate the CSR fallback to this subtree instead of
// erroring on the route. The boundary lives in page.tsx.
export function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { emitPulse } = useSonar();
  const [state, formAction] = useActionState(loginAction, INITIAL_STATE);

  // Controlled inputs — React 19's `<form action={...}>` resets
  // uncontrolled inputs after every successful action. Without
  // controlled values, the user would briefly see the form empty
  // between the action resolving and `router.push` painting the
  // next page. Holding email/password in local state side-steps the
  // reset entirely.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Bridges the gap between "action resolved successfully" and
  // "next page painted". `useFormStatus.pending` already flips back
  // to `false` at the moment the action resolves, so the submit
  // button would flicker to "Entrar" for one frame before nav. We
  // pass this to <SubmitButton loading=...> so it keeps the spinner
  // and disabled state until the route changes (and the form
  // unmounts).
  const isLeaving = state.status === "success";

  // Dedupe key — prevents the pulse-and-navigate side effect from
  // firing twice when both `state` and `searchParams` change in
  // the same render (which happens right after `router.replace`).
  const firedFor = useRef<string | null>(null);

  const urlError = searchParams.get("error");
  const from = searchParams.get("from") ?? "";
  // Set after a password is defined through an e-mailed link
  // (onboarding or "Esqueci minha senha"); no auto-login by design —
  // the user re-types it here.
  const passwordJustSet = searchParams.get("flash") === "password_set";

  useEffect(() => {
    let key: string | null = null;
    let react: (() => void) | null = null;

    if (state.status === "success") {
      key = `success:${state.redirectTo}`;
      react = () => {
        emitPulse("success");
        router.push(state.redirectTo);
      };
    } else if (state.status === "error") {
      key = `error:${state.reason}`;
      react = () => {
        emitPulse("danger");
        // Update URL so a refresh preserves the message and the
        // displayed error matches `urlError` (read below) on
        // subsequent renders.
        router.replace(`/login?error=${state.reason}`);
      };
    } else if (urlError) {
      // Initial render or after explicit URL navigation. Covers
      // the mid-session redirect path from the proxy / admin
      // layout (user_inactive, company_suspended).
      key = `url:${urlError}`;
      react = () => emitPulse("danger");
    }

    if (key && react && firedFor.current !== key) {
      firedFor.current = key;
      react();
    }
  }, [state, urlError, emitPulse, router]);

  // Error display prefers the URL param so the message survives
  // refresh after a failed action (which writes the URL above).
  const errorReason = urlError ?? null;
  const errorMessage = errorReason
    ? ERROR_MESSAGES[errorReason]
    : undefined;

  return (
    <div className="flex flex-col gap-6">
      {/* Success banner — same color-mix recipe as the error banner
          below, over --color-success. Set by the onboarding flow
          after the password is defined (no auto-login by design). */}
      {passwordJustSet && (
        <div
          role="status"
          className="rounded-md border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-success) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-success) 30%, transparent)",
            color: "var(--color-success)",
          }}
        >
          Senha definida. Faça login com sua nova senha.
        </div>
      )}

      {/* Error banner — same color-mix pattern as `.badge-warning`
          in the showcase (14% bg / 30% border / full warning
          text), rendered as a banner. Warning over danger because
          the spec asks for calm rather than alarming; the same
          warning treatment serves all three reason flags. */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border px-4 py-3 text-sm"
          style={{
            background:
              "color-mix(in oklab, var(--color-warning) 14%, transparent)",
            borderColor:
              "color-mix(in oklab, var(--color-warning) 30%, transparent)",
            color: "var(--color-warning)",
          }}
        >
          {errorMessage}
        </div>
      )}

      <form action={formAction} className="flex flex-col gap-5">
        {from && <input type="hidden" name="from" value={from} />}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="email"
            className="text-sm font-medium text-text-primary"
          >
            E-mail
          </label>
          <input
            id="email"
            type="email"
            name="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            readOnly={isLeaving}
            className="w-full rounded-md border border-border-strong bg-surface-card text-base text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)]"
            style={{
              paddingTop: "var(--input-py)",
              paddingBottom: "var(--input-py)",
              paddingLeft: "var(--input-px)",
              paddingRight: "var(--input-px)",
              transition:
                "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
            }}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <label
              htmlFor="password"
              className="text-sm font-medium text-text-primary"
            >
              Senha
            </label>
            <Link
              href="/esqueci-senha"
              className="text-xs font-medium text-sonar-700 underline underline-offset-2"
            >
              Esqueci minha senha
            </Link>
          </div>
          <input
            id="password"
            type="password"
            name="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            readOnly={isLeaving}
            className="w-full rounded-md border border-border-strong bg-surface-card text-base text-text-primary focus:border-sonar-500 focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--sonar-500)_18%,transparent)]"
            style={{
              paddingTop: "var(--input-py)",
              paddingBottom: "var(--input-py)",
              paddingLeft: "var(--input-px)",
              paddingRight: "var(--input-px)",
              transition:
                "border-color var(--duration-fast) var(--ease-out-water), box-shadow var(--duration-fast) var(--ease-out-water)",
            }}
          />
        </div>

        <SubmitButton loading={isLeaving}>Entrar</SubmitButton>
      </form>
    </div>
  );
}
