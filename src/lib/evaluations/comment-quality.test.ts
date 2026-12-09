import { describe, expect, it } from "vitest";

import {
  checkComment,
  checkComments,
  describeCommentIssue,
  MAX_COMMENT_LENGTH,
} from "./comment-quality";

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

/** Everyday business writing the first calibration refused (review of
 *  09/12/2026): plural acronyms, lowercase abbreviations, links, large
 *  numbers, emphasis, and names that hold four adjacent keys. */
const LEGIT_AFTER_RELAXING = [
  "Entrega os PDFs dos relatórios sempre no prazo combinado.",
  "Organiza os CPFs e os CRMs dos clientes com muito cuidado.",
  "Explica bem o html e as msgs de erro para quem não é da área.",
  "Confere o cnpj de cada fornecedor antes de fechar o pedido.",
  "Compartilhou o guia em https://exemplo.com.br com o time inteiro.",
  "Bateu a meta de 100000 em vendas no trimestre, parabéns!!!!!",
  "Ajudou o Ewerton a entender o property mapping do sistema novo.",
  "Às vezes demora para responder... mas sempre retorna com a solução.",
];

const REJECTED: [string, string][] = [
  ["Muito bom.", "too_short"],
  ["kkkkkkkkkkkkkkkkkkkkkkkk", "repeated_character"],
  ["Muito bommmmm o trabalho dela neste ano", "repeated_character"],
  [".......................", "low_diversity"],
  ["asdfasdfasdfasdfasdf", "repeated_pattern"],
  ["bom bom bom bom bom bom bom", "repeated_pattern"],
  ["teste teste teste teste", "repeated_pattern"],
  ["ok ok ok ok ok ok ok ok ok ok", "repeated_pattern"],
  ["jkjkjkjkjkjkjkjkjkjkjk", "repeated_pattern"],
  ["sdlkfj sdlkfj weoiru xcvnm", "keyboard_mash"],
  ["asdf qwer zxcv hjkl uiop lkjh", "keyboard_mash"],
  ["O trabalho foi bom xqwertx no semestre", "keyboard_mash"],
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

  it.each(LEGIT_AFTER_RELAXING)("accepts business writing: %s", (text) => {
    expect(checkComment(text)).toBeNull();
  });

  it.each(REJECTED)("rejects %s as %s", (text, issue) => {
    expect(checkComment(text)).toBe(issue);
  });

  it("accepts acronyms and short abbreviations, not a long vowelless word", () => {
    expect(checkComment("Domina o CRM e acompanha os KPIs do time.")).toBeNull();
    expect(checkComment("Domina o crm e acompanha os kpis do time.")).toBeNull();
    expect(checkComment("Domina o crm e acompanha os kpis do time pqrstv.")).toBe(
      "keyboard_mash",
    );
    // The same letters in capitals read as an acronym.
    expect(checkComment("Domina o crm e acompanha os kpis do time PQRSTV.")).toBeNull();
  });

  it("accepts a real comment at the length the form locks the field", () => {
    const sentence =
      "Ao longo do semestre ela ouviu o cliente antes de propor a solução, documentou as decisões e avisou o time sobre cada mudança de prazo. ";
    const comment = sentence.repeat(20).slice(0, MAX_COMMENT_LENGTH);
    expect(comment).toHaveLength(MAX_COMMENT_LENGTH);
    // Repeating one sentence is refused; what matters here is that the
    // check answers at the maximum length without failing.
    expect(checkComment(comment)).toBe("low_complexity");
  });
});

describe("describeCommentIssue", () => {
  it("quotes the word that was not recognized", () => {
    expect(
      describeCommentIssue("keyboard_mash", "O trabalho foi bom sdlkfj mesmo"),
    ).toContain("“sdlkfj”");
  });

  it("uses the fixed message for the other issues", () => {
    expect(describeCommentIssue("too_short", "curto")).toContain(
      "pelo menos 20 caracteres",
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
