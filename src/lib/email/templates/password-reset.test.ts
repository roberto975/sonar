import { describe, expect, it } from "vitest";

import {
  buildPasswordChangedNotice,
  buildPasswordResetLink,
} from "./password-reset";

const TOKEN = "a".repeat(64);

describe("buildPasswordResetLink", () => {
  it("sends a reset link to /redefinir-senha, valid for 1 hour", () => {
    const mail = buildPasswordResetLink({
      recipientName: "Ana <b>Souza</b>",
      tokenRaw: TOKEN,
      kind: "reset",
    });
    expect(mail.text).toContain(`/redefinir-senha?token=${TOKEN}`);
    expect(mail.text).toContain("1 hora");
    expect(mail.html).toContain("Olá, Ana.");
    expect(mail.html).not.toContain("<b>");
  });

  it("sends a first-access user to /onboarding instead", () => {
    const mail = buildPasswordResetLink({
      recipientName: "Bruno",
      tokenRaw: TOKEN,
      kind: "first_access",
    });
    expect(mail.text).toContain(`/onboarding?token=${TOKEN}`);
    expect(mail.text).not.toContain("/redefinir-senha");
    expect(mail.subject).toBe("Sonar: crie a sua senha");
  });
});

describe("buildPasswordChangedNotice", () => {
  it("says when, in Brasília time, and what to do if it was not you", () => {
    const mail = buildPasswordChangedNotice({
      changedAt: new Date("2026-12-08T17:05:00Z"),
    });
    expect(mail.text).toContain("08/12/2026 às 14:05 (horário de Brasília)");
    expect(mail.text).toContain("Esqueci minha senha");
    expect(mail.html).not.toContain("token=");
  });
});
