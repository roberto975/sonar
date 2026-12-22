import { describe, expect, it } from "vitest";

import { parseStartDateBRT } from "@/lib/dates";

import { buildFeedbackOwnerNotice } from "./feedback-owner-notice";

const BASE = {
  ownerName: "Lia Prado",
  companyName: "Jobin",
  cycleName: "Ciclo 2026 <b>",
  evaluateeCount: 3,
  withReportCount: 3,
  releaseAt: parseStartDateBRT("2026-12-24"),
};

describe("buildFeedbackOwnerNotice", () => {
  it("says the reports are ready when everyone has one, and that each can be released earlier", () => {
    const { subject, text } = buildFeedbackOwnerNotice(BASE);
    expect(subject).toBe(
      "Jobin: relatórios para a sua devolutiva do ciclo Ciclo 2026 <b>",
    );
    expect(text).toContain(
      "Você é responsável pela devolutiva de 3 pessoas, e os relatórios já estão no Sonar, na área Devolutivas.",
    );
    expect(text).toContain("Cada pessoa lê o próprio relatório em 24/12/2026.");
    expect(text).toContain(
      "você pode liberar o relatório daquela pessoa antes da data",
    );
    expect(text).not.toContain("sem relatório");
  });

  it("tells apart who has a report from who does not", () => {
    const { text } = buildFeedbackOwnerNotice({ ...BASE, withReportCount: 2 });
    expect(text).toContain(
      "Há relatório para 2 delas; para a outra, não houve respondentes suficientes",
    );
    expect(text).toContain(
      "Quem ficou sem relatório também só fica sabendo na mesma data, a menos que você libere o aviso antes.",
    );

    const several = buildFeedbackOwnerNotice({ ...BASE, withReportCount: 1 });
    expect(several.text).toContain("Há relatório para 1 delas; para as outras 2,");
  });

  it("does not promise reports when nobody has one", () => {
    const { subject, text } = buildFeedbackOwnerNotice({
      ...BASE,
      withReportCount: 0,
    });
    expect(subject).toBe("Jobin: o ciclo Ciclo 2026 <b> foi encerrado");
    expect(text).not.toContain("os relatórios já estão no Sonar");
    expect(text).toContain("o relatório de nenhuma delas");
    expect(text).toContain("Cada pessoa só fica sabendo disso em 24/12/2026.");

    const single = buildFeedbackOwnerNotice({
      ...BASE,
      evaluateeCount: 1,
      withReportCount: 0,
    });
    expect(single.text).toContain("devolutiva de 1 pessoa, mas");
    expect(single.text).toContain("o relatório dela");
  });

  it("escapes admin-set strings in the HTML and never counts more reports than people", () => {
    const { html } = buildFeedbackOwnerNotice({ ...BASE, withReportCount: 9 });
    expect(html).toContain("Ciclo 2026 &lt;b&gt;");
    expect(html).not.toContain("Ciclo 2026 <b>");
    expect(html).toContain("os relatórios já estão no Sonar");
  });
});
