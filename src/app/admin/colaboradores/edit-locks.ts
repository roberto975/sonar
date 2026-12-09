/**
 * Sonar — which fields of a person the acting manager may NOT change
 * (decision 09/12/2026; docs/ANONYMITY.md §3.8.1). PURE, shared by the edit
 * form (which shows a locked field read-only) and by updateMember (which
 * refuses a changed locked field), so the screen and the server cannot
 * disagree.
 *
 *   - E-mail: locked for everyone but the super_admin. The e-mail is the
 *     login and where "Esqueci minha senha" sends its link; a company admin
 *     able to repoint it could enter as that person.
 *   - Name of an admin: locked for a company admin, who edits only the job
 *     title and the direct leader of another admin (or their own).
 */
export interface MemberEditLocks {
  emailLocked: boolean;
  nameLocked: boolean;
}

export function memberEditLocks(input: {
  actorIsSuperAdmin: boolean;
  targetRole: "admin" | "member";
}): MemberEditLocks {
  if (input.actorIsSuperAdmin) {
    return { emailLocked: false, nameLocked: false };
  }
  return { emailLocked: true, nameLocked: input.targetRole === "admin" };
}
