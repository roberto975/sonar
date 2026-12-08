import { describe, expect, it } from "vitest";

import { buildCycleInvitation, scopeSentences } from "./cycle-invitation";

const BASE = {
  evaluatorName: "Ana Souza",
  companyName: "Jobin",
  cycleName: "Ciclo 2026",
  purpose: "Apoiar o PDI de 2027 <script>",
  evaluationPeriodStart: new Date("2026-01-01T03:00:00Z"),
  evaluationPeriodEnd: new Date("2026-12-01T02:59:59Z"),
  responseWindowEnd: new Date("2026-12-24T02:59:59Z"),
  evaluationCount: 4,
  includesSelf: true,
  feedbackOwnerCount: 1,
};

describe("scopeSentences", () => {
  it("tells how many evaluations, the self one and the identified ones", () => {
    expect(scopeSentences(BASE)).toEqual([
      "Você tem 4 avaliações para responder.",
      "Uma delas é a sua autoavaliação.",
      "Em 1 delas você é o responsável pelo feedback da pessoa avaliada: essa avaliação é identificada.",
      "As demais são anônimas.",
    ]);
  });

  it("keeps it short when every evaluation is anonymous", () => {
    expect(
      scopeSentences({ evaluationCount: 1, includesSelf: false, feedbackOwnerCount: 0 }),
    ).toEqual(["Você tem 1 avaliação para responder."]);
  });
});

describe("buildCycleInvitation", () => {
  it("carries purpose, period, deadline and tips, escaping the purpose", () => {
    const { html, text } = buildCycleInvitation(BASE);
    expect(html).toContain("Apoiar o PDI de 2027 &lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(text).toContain("Período avaliado: 01/01/2026 a 30/11/2026");
    expect(text).toContain("Prazo para responder: até 23/12/2026");
    expect(text).toContain("o comportamento que você observou");
  });

  it("leaves the purpose out when there is none", () => {
    const { text } = buildCycleInvitation({ ...BASE, purpose: null });
    expect(text).not.toContain("Propósito");
  });
});
