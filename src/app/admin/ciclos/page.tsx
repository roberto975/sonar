import {
  readAdminCompanyCookie,
  resolveAdminCompany,
} from "@/lib/auth/admin-company";
import { getCompanyContext } from "@/lib/auth/context";

import {
  checkPreconditions,
  listCompanies,
  listCycles,
} from "./queries";
import { CyclesList } from "./components/CyclesList";

/**
 * Ciclos — listagem (Sprint 2). Thin server wrapper. Resolves the
 * in-view company (admin → session; super_admin → sonar_admin_company
 * cookie), runs `checkPreconditions` so the "Criar ciclo" button can
 * be gated, lists all cycles for that company, and hands off to the
 * client island.
 *
 * Order is fixed at createdAt DESC (drafts the admin is editing
 * bubble to the top). Status filter is client-side.
 */
export default async function CiclosPage() {
  const ctx = await getCompanyContext();

  const companies = await listCompanies(ctx);

  if (ctx.role === "super_admin" && companies.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1
          className="text-2xl font-extrabold text-text-primary"
          style={{ letterSpacing: "-0.02em" }}
        >
          Ciclos
        </h1>
        <p className="mt-4 text-sm text-text-secondary">
          Nenhuma empresa cadastrada ainda.
        </p>
      </div>
    );
  }

  const cookieValue = await readAdminCompanyCookie();
  const { companyId: resolvedId, selectedCompany } = resolveAdminCompany(
    ctx,
    companies,
    cookieValue,
  );
  const companyId = resolvedId!;

  const [cycles, preconditions] = await Promise.all([
    listCycles(ctx, companyId),
    checkPreconditions(ctx, companyId),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <CyclesList
        cycles={cycles}
        preconditions={preconditions}
        companies={companies}
        isSuperAdmin={ctx.role === "super_admin"}
        selectedCompany={selectedCompany}
      />
    </div>
  );
}
