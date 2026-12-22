import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import { buildFeedbackReleaseReminder } from "./feedback-release-reminder";

const BASE = {
  ownerName: "Lia Prado",
  companyName: "Jobin",
  cycleName: "Ciclo 2026 <b>",
  pendingCount: 3,
  releaseAt: parseStartDateBRT("2026-12-24"),
  daysLeft: 3,
};

describe("buildFeedbackReleaseReminder", () => {
  it("gives the date, the days left and the count, and what the date does", () => {
    const { subject, text } = buildFeedbackReleaseReminder(BASE);
    expect(subject).toBe(
      "Jobin: os relatórios do ciclo Ciclo 2026 <b> abrem em 3 dias",
    );
    expect(text).toContain("Olá, Lia.");
    expect(text).toContain(
      "você é responsável pela devolutiva de 3 pessoas que ainda não liberou. A data de liberação do ciclo é 24/12/2026, em 3 dias.",
    );
    expect(text).toContain(
      "essas pessoas passam a ler o próprio relatório (ou o aviso de que não houve relatório), com ou sem a conversa de devolutiva",
    );
    expect(text).toContain("na página da devolutiva de cada uma");
  });

  it("says 'amanhã' on the last day and agrees in number with one person", () => {
    const { subject, text } = buildFeedbackReleaseReminder({
      ...BASE,
      pendingCount: 1,
      daysLeft: 1,
    });
    expect(subject).toBe("Jobin: os relatórios do ciclo Ciclo 2026 <b> abrem amanhã");
    expect(text).toContain("devolutiva de 1 pessoa que ainda não liberou");
    expect(text).toContain("24/12/2026, amanhã.");
    expect(text).toContain("essa pessoa passa a ler");
    expect(text).toContain("na página da devolutiva dela");
  });

  it("escapes admin-set strings in the HTML", () => {
    const { html } = buildFeedbackReleaseReminder(BASE);
    expect(html).toContain("Ciclo 2026 &lt;b&gt;");
    expect(html).not.toContain("Ciclo 2026 <b>");
    expect(html).toContain("<strong>3 pessoas</strong>");
  });
});
