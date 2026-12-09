import { describe, expect, it } from "vitest";

import type { FindUserForLoginRow } from "./find-user-for-login";
import {
  accountStillValid,
  credentialStamp,
  SESSION_MAX_AGE_SECONDS,
  SESSION_REVALIDATE_SECONDS,
  sessionVerdict,
} from "./session-policy";

const LOGIN = 1_800_000_000;

describe("sessionVerdict", () => {
  it("keeps a session checked a moment ago", () => {
    expect(
      sessionVerdict({ loginAt: LOGIN, checkedAt: LOGIN, nowSeconds: LOGIN + 60 }),
    ).toBe("keep");
  });

  it("asks for a database check once the last one is stale", () => {
    expect(
      sessionVerdict({
        loginAt: LOGIN,
        checkedAt: LOGIN,
        nowSeconds: LOGIN + SESSION_REVALIDATE_SECONDS,
      }),
    ).toBe("revalidate");
    expect(
      sessionVerdict({ loginAt: LOGIN, checkedAt: undefined, nowSeconds: LOGIN + 1 }),
    ).toBe("revalidate");
  });

  it("ends 12 hours after the login, however recent the last check", () => {
    const now = LOGIN + SESSION_MAX_AGE_SECONDS;
    expect(sessionVerdict({ loginAt: LOGIN, checkedAt: now - 1, nowSeconds: now })).toBe(
      "expired",
    );
    expect(
      sessionVerdict({ loginAt: LOGIN, checkedAt: now - 2, nowSeconds: now - 1 }),
    ).toBe("keep");
  });

  it("ends a session issued before the login stamp existed", () => {
    expect(
      sessionVerdict({ loginAt: undefined, checkedAt: undefined, nowSeconds: LOGIN }),
    ).toBe("expired");
  });
});

describe("accountStillValid", () => {
  const row: FindUserForLoginRow = {
    id: "user-1",
    name: "Ana",
    password_hash: "$2b$12$stored-hash-at-login",
    role: "member",
    company_id: "company-1",
    user_is_active: true,
    company_is_active: true,
  };
  const session = {
    userId: "user-1",
    role: "member" as const,
    companyId: "company-1",
    credentialStamp: credentialStamp(row.password_hash),
  };

  it("accepts the account as it was at login", () => {
    expect(accountStillValid(session, row)).toBe(true);
  });

  it("rejects a deactivated account", () => {
    expect(accountStillValid(session, { ...row, user_is_active: false })).toBe(false);
  });

  it("rejects after the password changed", () => {
    expect(
      accountStillValid(session, { ...row, password_hash: "$2b$12$another-hash" }),
    ).toBe(false);
  });

  it("rejects when the e-mail no longer belongs to this user", () => {
    expect(accountStillValid(session, { ...row, id: null, role: null })).toBe(false);
    expect(accountStillValid(session, { ...row, id: "user-2" })).toBe(false);
  });

  it("rejects when the role or the company changed", () => {
    expect(accountStillValid(session, { ...row, role: "admin" })).toBe(false);
    expect(accountStillValid(session, { ...row, company_id: "company-2" })).toBe(false);
  });

  it("rejects a session without a credential stamp", () => {
    expect(
      accountStillValid({ ...session, credentialStamp: undefined }, row),
    ).toBe(false);
  });
});

describe("credentialStamp", () => {
  it("is short, stable and different for different hashes", () => {
    const stamp = credentialStamp("$2b$12$stored-hash-at-login");
    expect(stamp).toHaveLength(16);
    expect(credentialStamp("$2b$12$stored-hash-at-login")).toBe(stamp);
    expect(credentialStamp("$2b$12$another-hash")).not.toBe(stamp);
  });
});
