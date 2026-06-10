import { getCompanyContext } from "@/lib/auth/context";
import { getThemeCookie } from "@/lib/theme/cookie";
import { ThemeToggle } from "@/components/topbar/ThemeToggle";

import { ChangePasswordForm } from "./ChangePasswordForm";

/**
 * Sonar — /configuracoes (PRODUCT.md §2.2): account (change password) +
 * appearance (theme). Available to every authenticated role — the password
 * path is scoped to the caller's own row by RLS (M0032 for members; the
 * company/super policies for the rest). E-mail is fixed by design (set by
 * the admin), so the account section is the password alone.
 */
export default async function ConfiguracoesPage() {
  // Auth gate: throws without a session (the proxy already redirects
  // unauthenticated page requests; this is the defense-in-depth layer).
  await getCompanyContext();
  const theme = await getThemeCookie();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-text-primary">
          Configurações
        </h1>
        <p className="text-sm text-text-secondary">
          Sua conta e preferências de aparência.
        </p>
      </header>

      <section className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-5 py-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-semibold text-text-primary">Conta</h2>
          <p className="text-xs text-text-secondary">
            Seu e-mail de acesso é definido pelo administrador e não pode ser
            alterado aqui.
          </p>
        </div>
        <ChangePasswordForm />
      </section>

      <section className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-card px-5 py-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-semibold text-text-primary">
            Aparência
          </h2>
          <p className="text-xs text-text-secondary">
            Tema claro ou escuro. A preferência vale para este navegador.
          </p>
        </div>
        <ThemeToggle currentTheme={theme} />
      </section>
    </div>
  );
}
