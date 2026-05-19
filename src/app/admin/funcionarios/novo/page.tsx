import Link from "next/link";
import { redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";

import { listCompanies } from "../queries";
import { CreateMemberForm } from "../components/CreateMemberForm";

/**
 * Cadastrar funcionário (Server Component).
 *
 * Scope resolution mirrors the listing:
 *   - admin: company comes from the session; the form's hidden
 *     companyId is irrelevant (createMember ignores it for admin).
 *   - super_admin: must arrive with a valid ?empresa= (set by the
 *     "Cadastrar" link, which carries the selected company). Without
 *     it there is no company to create into — bounce back to the
 *     list so the flow goes through the empresa filter. The UUID is
 *     re-validated against the real list (a querystring value is
 *     untrusted).
 */
export default async function NovoFuncionarioPage({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string }>;
}) {
  const ctx = await getCompanyContext();
  const sp = await searchParams;

  let companyId: string;
  let companyName: string | null = null;

  if (ctx.role === "super_admin") {
    const companies = await listCompanies(ctx);
    const picked = companies.find((c) => c.id === sp.empresa);
    if (!picked) {
      redirect("/admin/funcionarios");
    }
    companyId = picked.id;
    companyName = picked.name;
  } else {
    companyId = ctx.companyId;
  }

  const backHref =
    ctx.role === "super_admin"
      ? `/admin/funcionarios?empresa=${companyId}`
      : "/admin/funcionarios";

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
        Cadastrar funcionário
      </h1>

      <div className="mt-8">
        <CreateMemberForm
          companyId={companyId}
          companyName={companyName}
          backHref={backHref}
        />
      </div>
    </div>
  );
}
