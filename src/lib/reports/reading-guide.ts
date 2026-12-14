/**
 * Sonar — "Como ler este relatório" (board request 07/12/2026, item 8a).
 * One copy for the screen (open on every visit, closable with one click)
 * and the PDF, so the two never drift apart.
 *
 * The text speaks to the evaluatee ("você"); the feedback owner's page
 * says above it that "você" means the person being evaluated.
 *
 * Two constraints on the copy, both from the review of 09/12/2026:
 *   - It states the grouping rule as it is (docs/ANONYMITY.md §3.5, §3.16):
 *     a group stands alone with 3 or more, exactly 2 anonymous respondents
 *     show as "Geral", and the feedback owner is identified. The first
 *     version said no group ever has fewer than 3 people.
 *   - It names nothing only one medium draws. The screen marks the series
 *     with ▼ and ▲ and the PDF with a square and a dashed line; each has
 *     its own legend next to the chart. The same goes for position: on the
 *     screen the highlights sit below the guide, in the PDF on the page
 *     after the preface (14/12/2026), so the text says "depois deste guia".
 */

export interface ReadingGuideItem {
  title: string;
  text: string;
}

export const READING_GUIDE_TITLE = "Como ler este relatório";

export const READING_GUIDE: readonly ReadingGuideItem[] = [
  {
    title: "Para que serve",
    text: "Este relatório mostra como as pessoas que trabalham com você percebem o seu dia a dia. Ele serve para o seu desenvolvimento, não é uma avaliação de desempenho.",
  },
  {
    title: "Comece pelos destaques",
    text: "Logo depois deste guia vêm os pontos em que o grupo te vê mais forte, os que ficaram com as médias mais baixas e as perguntas em que a sua visão mais se afastou da do grupo. São os melhores lugares para começar a conversa de devolutiva.",
  },
  {
    title: "Como as notas são agrupadas",
    text: "As notas vão de 1 a 5. Cada média junta as respostas de um grupo de avaliadores. Um grupo só aparece sozinho quando tem 3 pessoas ou mais; grupos menores são somados a outros, por isso você pode ver nomes como “Pares + Líderes”. Quando só 2 pessoas responderam de forma anônima, elas aparecem juntas como “Geral”. A avaliação do responsável pelo feedback é identificada: aparece à parte, com o nome dele.",
  },
  {
    title: "Diferenças não são erros",
    text: "Quando a sua visão e a do grupo não batem, não há um lado certo. A diferença mostra onde vale perguntar “o que as pessoas estão vendo que eu não vejo?”, ou reconhecer uma força que você ainda não reconhece.",
  },
  {
    title: "Comentários",
    text: "Leia buscando o que se repete, não a frase isolada. Os comentários são anônimos de propósito: tentar adivinhar quem escreveu tira o foco do que importa.",
  },
  {
    title: "A nota final fica no fim",
    text: "Ela resume tudo num número de 0 a 100, com o peso de cada seção, e não inclui a sua autoavaliação. Ajuda a comparar ciclos, mas diz menos que os detalhes.",
  },
];
