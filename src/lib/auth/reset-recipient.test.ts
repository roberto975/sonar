import { describe, expect, it } from "vitest";

import type { FindUserForLoginRow } from "./find-user-for-login";
import { resetRecipient } from "./reset-recipient";

const MEMBER: FindUserForLoginRow = {
  id: "8d3c8a62-5a59-4a43-9a8a-1f7e2c5d9b10",
  name: "Ana Souza",
  password_hash: "$2b$12$hash",
  role: "member",
  company_id: "1b0e6a8e-9f32-4c1c-8d4a-2f5b7c9e0a11",
  user_is_active: true,
  company_is_active: true,
};

describe("resetRecipient", () => {
  it("accepts an active member or admin of an active company", () => {
    expect(resetRecipient(MEMBER)).toEqual({ userId: MEMBER.id, name: "Ana Souza" });
    expect(resetRecipient({ ...MEMBER, role: "admin" })).not.toBeNull();
  });

  it("sends nothing when there is no account", () => {
    expect(
      resetRecipient({ ...MEMBER, id: null, name: null, role: null, company_id: null, user_is_active: false }),
    ).toBeNull();
  });

  it("sends nothing to an inactive user or a suspended company", () => {
    expect(resetRecipient({ ...MEMBER, user_is_active: false })).toBeNull();
    expect(resetRecipient({ ...MEMBER, company_is_active: false })).toBeNull();
  });

  it("never resets the super_admin through the portal", () => {
    expect(resetRecipient({ ...MEMBER, role: "super_admin", company_id: null })).toBeNull();
  });
});
