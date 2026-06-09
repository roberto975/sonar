import { type CompanyContext } from "./context";

/**
 * Sonar — system super_admin identity for background/finalization jobs that act
 * on behalf of NO logged-in user: the daily cron (src/app/api/cron/daily) and
 * the manual "Encerrar ciclo" finalization (admin/ciclos closeCycle).
 *
 * super_admin RLS gates on the role only, and withTenant validates userId is a
 * UUID v4 — so this sentinel identifies no one and sets no company scope. It is
 * used ONLY to run privileged system steps (e.g. runClosingShuffle, which reads
 * super_admin-only `pending_submissions`); those steps return aggregates/counts,
 * never raw buffer data, so a non-super_admin caller that triggers them (an
 * admin closing their cycle) never gains read access to anything they couldn't
 * already see.
 */
export const SYSTEM_CONTEXT: CompanyContext = {
  role: "super_admin",
  userId: "00000000-0000-4000-8000-000000000000",
  companyId: null,
};
