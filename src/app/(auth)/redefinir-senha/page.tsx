import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { TOKEN_RE, isTokenUsable } from "@/lib/auth/password-token";

import { SetPasswordForm } from "../SetPasswordForm";
import { resetPasswordAction } from "./actions";

/**
 * Sonar — /redefinir-senha?token=… (board request 07/12/2026, M0044).
 *
 * Same three steps as /onboarding: bounce a logged-in user, check the
 * token shape, then peek (read-only, so a mail scanner opening the link
 * does not burn it). Expired, used, superseded and unknown links share
 * one panel. Consume at submit stays the authority.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "member" ? "/dashboard" : "/admin");
  }

  const { token } = await searchParams;
  const usable =
    token !== undefined &&
    TOKEN_RE.test(token) &&
    (await isTokenUsable(token, "password_reset"));

  if (!token || !usable) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-text-primary">
          Este link não é válido
        </h2>
        <p className="text-sm text-text-secondary">
          Ele pode ter expirado (vale por 1 hora), já ter sido usado ou ter
          sido substituído por um pedido mais recente. Verifique se copiou o
          link inteiro do e-mail.
        </p>
        <p className="text-sm text-text-secondary">
          <Link
            href="/esqueci-senha"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            Peça um novo link
          </Link>{" "}
          ou{" "}
          <Link
            href="/login"
            className="font-medium text-sonar-700 underline underline-offset-2"
          >
            volte para o login
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <SetPasswordForm
      token={token}
      action={resetPasswordAction}
      title="Redefinir senha"
      intro="Escolha uma senha nova para acessar o Sonar."
      submitLabel="Salvar nova senha"
      pendingLabel="Salvando…"
    />
  );
}
