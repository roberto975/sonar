"use client";

import { useTransition } from "react";

import { setAdminCompanyAction } from "@/app/admin/actions";

/**
 * Empresa selector — rendered only for super_admin (the pages do not
 * mount it otherwise). Persists the choice in the HttpOnly
 * sonar_admin_company cookie via setAdminCompanyAction; the action's
 * revalidatePath rebuilds the /admin tree, so every Server Component
 * re-reads the cookie on the next render (no router.refresh needed).
 *
 * useTransition's isPending disables the <select> while the round-trip
 * is in flight so the user can't fire two changes back-to-back and
 * race the revalidation.
 *
 * See src/lib/auth/admin-company.ts for why the choice lives in a
 * cookie instead of `?empresa=<uuid>` (UUIDs in URLs leak via history,
 * referer, screen-share, logs).
 */
export function EmpresaFilter({
  companies,
  selected,
}: {
  companies: { id: string; name: string }[];
  selected: string;
}) {
  const [isPending, startTransition] = useTransition();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value;
    startTransition(async () => {
      await setAdminCompanyAction(next);
    });
  }

  return (
    <label className="flex items-center gap-2">
      <span className="text-sm text-text-secondary">Empresa</span>
      <select
        value={selected}
        onChange={onChange}
        disabled={isPending}
        className="rounded-[var(--radius-md)] border border-border-default bg-surface-card text-sm text-text-primary disabled:opacity-60"
        style={{ padding: "var(--input-py) var(--input-px)" }}
      >
        {companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
