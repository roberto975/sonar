import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";
import { truncateWithEllipsis } from "@/lib/strings";

import { findMemberById } from "../queries";
import { EditMemberForm } from "../components/EditMemberForm";
import { StatusBadge } from "../components/StatusBadge";

const DATE_FMT = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });

/**
 * Editar funcionário (Server Component).
 *
 * findMemberById is RLS-scoped: a member outside the caller's scope
 * (or absent) returns null and we redirect to the list with
 * ?error=not_found — same generic outcome for "doesn't exist" and
 * "exists in another tenant", so nothing leaks across companies.
 * Back-link/scope is derived from the member's own companyId.
 *
 * Only name/email are editable (the form). Role/Status/Criado
 * em/Criado por are read-only context shown outside the form —
 * role/company are never editable by decision; status changes go
 * through the toggle.
 */
export default async function EditarFuncionarioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getCompanyContext();
  const { id } = await params;

  const member = await findMemberById(ctx, id);
  if (!member) {
    redirect(
      `/admin/funcionarios?error=not_found&empresa=${ctx.companyId ?? ""}`,
    );
  }

  const backHref = `/admin/funcionarios?empresa=${member.companyId}`;

  return (
    <div className="mx-auto max-w-xl px-6 py-12">
      <Link
        href={backHref}
        className="text-sonar-500 underline-offset-2 hover:underline"
        style={{ fontSize: "var(--text-sm)" }}
      >
        ← Voltar
      </Link>
      <h1
        className="mt-4 font-extrabold text-text-primary"
        style={{ fontSize: "var(--text-2xl)", letterSpacing: "-0.02em" }}
      >
        Editar funcionário
      </h1>

      <div className="mt-8">
        <EditMemberForm
          id={member.id}
          defaultName={member.name}
          defaultEmail={member.email}
          backHref={backHref}
        />
      </div>

      <dl
        className="mt-10 grid grid-cols-2 gap-4 border-t border-border-subtle pt-6 text-text-secondary"
        style={{ fontSize: "var(--text-sm)" }}
      >
        <div>
          <dt className="text-text-tertiary">Status</dt>
          <dd className="mt-1">
            <StatusBadge status={member.status} />
          </dd>
        </div>
        <div>
          <dt className="text-text-tertiary">Criado em</dt>
          <dd className="mt-1 text-text-primary">
            {DATE_FMT.format(member.createdAt)}
          </dd>
        </div>
        <div>
          <dt className="text-text-tertiary">Criado por</dt>
          <dd
            className="mt-1 text-text-primary"
            title={member.createdByEmail ?? undefined}
          >
            {truncateWithEllipsis(member.createdByEmail)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
