"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Empresa selector — rendered only for super_admin (the page does
 * not mount it otherwise). Writes `?empresa=<uuid>` and preserves
 * the other filters. `router.replace` (not push) so the filter does
 * not pile up browser history.
 *
 * TODO(Sprint 4+): persist the last-selected company per super_admin
 * in a cookie. "First company by name" as the default can shift
 * unexpectedly once a second company is onboarded — remembering the
 * choice is the better UX.
 */
export function EmpresaFilter({
  companies,
  selected,
}: {
  companies: { id: string; name: string }[];
  selected: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const params = new URLSearchParams(searchParams);
    params.set("empresa", e.target.value);
    router.replace(`${pathname}?${params.toString()}`);
  }

  return (
    <label className="flex items-center gap-2">
      <span
        className="text-text-secondary"
        style={{ fontSize: "var(--text-sm)" }}
      >
        Empresa
      </span>
      <select
        value={selected}
        onChange={onChange}
        className="rounded-[var(--radius-md)] border border-border-default bg-surface-card text-text-primary"
        style={{
          fontSize: "var(--text-sm)",
          padding: "var(--input-py) var(--input-px)",
        }}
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
