import { z } from "zod";

/**
 * Validation schemas for the colaboradores CRUD.
 *
 * Server-side only (the actions import these). Email is trimmed and
 * lowercased before validation so it satisfies the
 * users_email_is_lowercase CHECK constraint (M0001) and matches the
 * case-insensitive UNIQUE without citext — the DB stores exactly
 * what we validate here.
 *
 * Neither schema includes `role` or `companyId-as-editable`: a
 * member is always created as 'member' (no promotion via UI — that
 * is a SQL/migration operation, CLAUDE.md decision) and a member
 * never changes company. `companyId` appears on Create only as the
 * super_admin target-company selector, validated as a UUID and then
 * re-checked against the real company list in the action (a UUID
 * shape check is not an authorization check).
 *
 * zod v4: `z.email()` / `z.uuid()` are the current top-level
 * validators (the old `z.string().email()` chain is deprecated).
 */

const emailField = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.email("E-mail inválido.").max(320, "E-mail muito longo."),
);

const nameField = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório.")
  .max(255, "Nome muito longo.");

// Job title (M0040): optional, up to 100 chars; trimmed, empty → null so
// "no title" has one representation (DB CHECK users_job_title_length).
export const jobTitleField = z
  .string()
  .trim()
  .max(100, "Cargo muito longo (máximo 100 caracteres).")
  .nullish()
  .transform((value) => (value ? value : null));

// Direct leader (M0040): optional user id; the action checks it belongs to
// the same company and is not the person themself.
const directLeaderIdField = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.uuid("Líder inválido.").nullable(),
);

export const CreateMemberSchema = z.object({
  name: nameField,
  email: emailField,
  jobTitle: jobTitleField,
  directLeaderId: directLeaderIdField,
  // Only meaningful for super_admin (admin's company comes from the
  // session and any submitted value is ignored). Empty string from a
  // form field is normalized to undefined before the UUID check.
  companyId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.uuid("Empresa inválida.").optional(),
  ),
});

export const UpdateMemberSchema = z.object({
  name: nameField,
  email: emailField,
  jobTitle: jobTitleField,
  directLeaderId: directLeaderIdField,
});

export type CreateMemberInput = z.infer<typeof CreateMemberSchema>;
export type UpdateMemberInput = z.infer<typeof UpdateMemberSchema>;
