import { z } from "zod";

import { CreateMemberSchema, jobTitleField } from "./schema";
import type { ImportRowError } from "./queries";

/**
 * Sonar — what an Excel import will do, decided before anything is written
 * (PURE: no I/O). The action (importMembersFromExcel) feeds it the parsed
 * sheet and the company's users that the sheet mentions, then writes the
 * plan in one transaction, or nothing when `rowErrors` is not empty.
 *
 * Rules (decision 08/12/2026; docs/PRODUCT.md §2.3, "Cadastro de
 * colaboradores"):
 *   - a new e-mail becomes a pending member, as before;
 *   - an e-mail already in the company UPDATES that person: name always,
 *     job title and direct leader only when the cell is filled (a blank
 *     cell keeps the current value, so a sheet with just Nome and E-mail
 *     never erases anything);
 *   - an admin importing cannot change another admin (same rule as the
 *     edit form: admins manage members only);
 *   - the direct leader is given by e-mail and must be in the company or
 *     in the same sheet; never the person themself. It is linked in a
 *     second pass, after the new people exist (a leader can be a new row).
 */

export interface ImportSheetRow {
  /** 1-based sheet row (header is row 1), for error messages. */
  row: number;
  name: string;
  email: string;
  jobTitle: string;
  leaderEmail: string;
}

export interface ExistingCompanyUser {
  id: string;
  email: string;
  role: "admin" | "member";
}

export interface ImportPlan {
  inserts: { row: number; name: string; email: string; jobTitle: string | null }[];
  /** jobTitle null = keep the current one. */
  updates: { row: number; id: string; name: string; jobTitle: string | null }[];
  /** Second pass: set the direct leader of `email` to the user `leaderEmail`. */
  leaderLinks: { email: string; leaderEmail: string }[];
  rowErrors: ImportRowError[];
}

interface ValidRow {
  row: number;
  name: string;
  email: string;
  jobTitle: string | null;
  leaderEmail: string | null;
}

const leaderEmailField = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.union([z.literal(""), z.email("E-mail do líder inválido.")]),
);

export function planMemberImport(
  sheetRows: ImportSheetRow[],
  existingByEmail: Map<string, ExistingCompanyUser>,
  actorRole: "admin" | "super_admin",
): ImportPlan {
  const rowErrors: ImportRowError[] = [];
  const valid = uniqueByEmail(validateRows(sheetRows, rowErrors), rowErrors);
  const sheetEmails = new Set(valid.map((r) => r.email));

  const plan: ImportPlan = { inserts: [], updates: [], leaderLinks: [], rowErrors };
  for (const r of valid) {
    const existing = existingByEmail.get(r.email);
    if (existing?.role === "admin" && actorRole === "admin") {
      rowErrors.push({
        row: r.row,
        message: "Este e-mail é de um administrador; a importação não altera administradores.",
      });
      continue;
    }
    const leaderProblem = leaderError(r, sheetEmails, existingByEmail);
    if (leaderProblem) {
      rowErrors.push({ row: r.row, message: leaderProblem });
      continue;
    }
    if (existing) {
      plan.updates.push({ row: r.row, id: existing.id, name: r.name, jobTitle: r.jobTitle });
    } else {
      plan.inserts.push({ row: r.row, name: r.name, email: r.email, jobTitle: r.jobTitle });
    }
    if (r.leaderEmail) {
      plan.leaderLinks.push({ email: r.email, leaderEmail: r.leaderEmail });
    }
  }
  rowErrors.sort((a, b) => a.row - b.row);
  return plan;
}

/** Field rules shared with the single-person form (CreateMemberSchema). */
function validateRows(
  sheetRows: ImportSheetRow[],
  rowErrors: ImportRowError[],
): ValidRow[] {
  const valid: ValidRow[] = [];
  for (const r of sheetRows) {
    const member = CreateMemberSchema.safeParse({ name: r.name, email: r.email });
    const jobTitle = jobTitleField.safeParse(r.jobTitle);
    const leaderEmail = leaderEmailField.safeParse(r.leaderEmail);
    const issue =
      member.error?.issues[0] ?? jobTitle.error?.issues[0] ?? leaderEmail.error?.issues[0];
    if (!member.success || !jobTitle.success || !leaderEmail.success) {
      rowErrors.push({ row: r.row, message: issue?.message ?? "Linha inválida." });
      continue;
    }
    valid.push({
      row: r.row,
      name: member.data.name,
      email: member.data.email,
      jobTitle: jobTitle.data,
      leaderEmail: leaderEmail.data === "" ? null : leaderEmail.data,
    });
  }
  return valid;
}

/** An e-mail may appear once in the sheet; later repeats are errors. */
function uniqueByEmail(rows: ValidRow[], rowErrors: ImportRowError[]): ValidRow[] {
  const firstSeenAt = new Map<string, number>();
  const unique: ValidRow[] = [];
  for (const r of rows) {
    const previous = firstSeenAt.get(r.email);
    if (previous !== undefined) {
      rowErrors.push({
        row: r.row,
        message: `E-mail repetido na planilha (já aparece na linha ${previous}).`,
      });
      continue;
    }
    firstSeenAt.set(r.email, r.row);
    unique.push(r);
  }
  return unique;
}

function leaderError(
  r: ValidRow,
  sheetEmails: Set<string>,
  existingByEmail: Map<string, ExistingCompanyUser>,
): string | null {
  if (!r.leaderEmail) return null;
  if (r.leaderEmail === r.email) {
    return "Uma pessoa não pode ser líder direta de si mesma.";
  }
  if (!sheetEmails.has(r.leaderEmail) && !existingByEmail.has(r.leaderEmail)) {
    return "Líder direto não encontrado: cadastre-o na empresa ou inclua-o na planilha.";
  }
  return null;
}
