import { describe, expect, it } from "vitest";

import { memberEditLocks } from "./edit-locks";

describe("memberEditLocks", () => {
  it("never lets a company admin change an e-mail", () => {
    expect(
      memberEditLocks({ actorIsSuperAdmin: false, targetRole: "member" }),
    ).toEqual({ emailLocked: true, nameLocked: false });
    expect(
      memberEditLocks({ actorIsSuperAdmin: false, targetRole: "admin" }),
    ).toEqual({ emailLocked: true, nameLocked: true });
  });

  it("leaves every field open to the super_admin", () => {
    for (const targetRole of ["admin", "member"] as const) {
      expect(memberEditLocks({ actorIsSuperAdmin: true, targetRole })).toEqual({
        emailLocked: false,
        nameLocked: false,
      });
    }
  });
});
