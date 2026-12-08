import { describe, expect, it } from "vitest";

import { checkComment, checkComments } from "./comment-quality";

/**
 * Pins the calibration of the comment filter (board item 5): real 360
 * feedback in Portuguese must pass; filler and keyboard noise must not.
 * If a threshold changes, both lists must still hold.
 */

const LEGIT = [
  "Comunica as prioridades do time com clareza e antecedência, o que ajuda todos a se organizarem.",
  "Poderia dar mais retorno sobre as entregas, às vezes fico sem saber se o trabalho atendeu.",
  "Ótima colega, sempre disposta a ajudar quando alguém trava em um problema técnico.",
  "Precisa melhorar a pontualidade nas reuniões.",
  "Bom trabalho, continue assim no próximo ano!",
  "Lidera bem o time e escuta as pessoas.",
  "Excelente profissional, referência técnica para o time de TI e para o CRM.",
  "Sempre colabora com o time.",
  "Às vezes se compromete com prazos que não consegue cumprir.",
  "Tem muito conhecimento técnico, mas poderia compartilhar mais com os colegas.",
  "Faz boas perguntas nas reuniões de planejamento.",
  "Ao longo do semestre percebi que ela se preocupa em entender o contexto do cliente antes de propor uma solução. Isso evita retrabalho e deixa o time mais seguro nas entregas. Como sugestão, acho que ela poderia documentar melhor as decisões que toma nas reuniões com o cliente.",
];

const REJECTED: [string, string][] = [
  ["Muito bom.", "too_short"],
  ["kkkkkkkkkkkkkkkkkkkkkkkk", "repeated_character"],
  [".......................", "repeated_character"],
  ["asdfasdfasdfasdfasdf", "repeated_pattern"],
  ["bom bom bom bom bom bom bom", "repeated_pattern"],
  ["teste teste teste teste", "repeated_pattern"],
  ["ok ok ok ok ok ok ok ok ok ok", "repeated_pattern"],
  ["jkjkjkjkjkjkjkjkjkjkjk", "repeated_pattern"],
  ["sdlkfj sdlkfj weoiru xcvnm", "keyboard_mash"],
  ["nada a declarar nada a declarar nada a declarar", "low_complexity"],
  ["qualquer coisa qualquer coisa qualquer coisa", "low_complexity"],
  [
    "Cumpre prazos, comunica bem, ajuda os colegas, participa das reuniões, cumpre prazos, comunica bem, ajuda os colegas, participa das reuniões, cumpre prazos, comunica bem, ajuda os colegas, participa das reuniões.",
    "low_complexity",
  ],
];

describe("checkComment", () => {
  it.each(LEGIT)("accepts real feedback: %s", (text) => {
    expect(checkComment(text)).toBeNull();
  });

  it.each(REJECTED)("rejects %s as %s", (text, issue) => {
    expect(checkComment(text)).toBe(issue);
  });

  it("accepts acronyms in capitals but not the same letters in lowercase", () => {
    expect(checkComment("Domina o CRM e acompanha os KPIs do time.")).toBeNull();
    expect(checkComment("Domina o crm e acompanha o kpis do time pqpq.")).toBe(
      "keyboard_mash",
    );
  });
});

describe("checkComments", () => {
  it("flags the repeat of a comment, not the first one", () => {
    const issues = checkComments([
      { key: "q1", text: "Comunica bem as prioridades do time." },
      { key: "q2", text: "Comunica bem as prioridades do time!" },
      { key: "q3", text: "" },
    ]);
    expect([...issues]).toEqual([["q2", "duplicate"]]);
  });

  it("skips empty comments and reports each one's own issue", () => {
    const issues = checkComments([
      { key: "q1", text: "   " },
      { key: "q2", text: "curto" },
    ]);
    expect([...issues]).toEqual([["q2", "too_short"]]);
  });
});
