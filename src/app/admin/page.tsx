import Link from "next/link";

import { auth } from "@/auth";
import { getCompanyContext } from "@/lib/auth/context";

/**
 * Sonar — admin area root (Sprint 1 placeholder).
 *
 * Exists so admin/super_admin have a real landing page: the top-bar
 * brand links here, the proxy promotes admins off bare /dashboard
 * here, and RootPage routes them here. The real content — the
 * Colaboradores / Perguntas / Templates CRUDs — lands in Entregável 3
 * (see docs/ROADMAP.md). Until then this is an honest "under
 * construction" surface, not a 404.
 *
 * `getCompanyContext()` is the auth/policy gate (throws without a
 * valid session; the admin layout already asserted the company is
 * active). `auth()` is the free per-request cache hit used only for
 * the greeting — the session carries no display name in V1
 * (TODO(M0011) in Topbar.tsx), so we greet with the email.
 */
export default async function AdminHomePage() {
  await getCompanyContext();
  const session = await auth();
  const greeting = session?.user?.email ?? "administrador";

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1
        className="font-extrabold text-text-primary"
        style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
      >
        Painel administrativo
      </h1>
      <p
        className="mt-2 text-text-secondary"
        style={{ fontSize: "var(--text-base)" }}
      >
        Bem-vindo, {greeting}.
      </p>

      <section className="mt-10 rounded-[var(--radius-lg)] border border-border-subtle bg-surface-card p-6">
        <h2
          className="font-semibold text-text-primary"
          style={{ fontSize: "var(--text-lg)" }}
        >
          Próximas etapas (Sprint 1)
        </h2>
        <ul className="mt-4 flex flex-col gap-3">
          {[
            { label: "Colaboradores", href: "/admin/colaboradores" },
            { label: "Perguntas e seções" },
            { label: "Templates" },
          ].map(({ label, href }) => (
            <li
              key={label}
              className="flex items-center justify-between border-b border-border-subtle pb-3 last:border-0 last:pb-0 text-text-secondary"
              style={{ fontSize: "var(--text-sm)" }}
            >
              {href ? (
                <Link
                  href={href}
                  className="text-sonar-500 underline-offset-2 hover:underline"
                >
                  {label}
                </Link>
              ) : (
                <span className="text-text-primary">{label}</span>
              )}
              {!href && (
                <span
                  className="rounded-[var(--radius-sm)] bg-surface-shallow px-2 py-1 text-text-tertiary"
                  style={{ fontSize: "var(--text-xs)" }}
                >
                  em construção
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
