/**
 * Sonar — "Como ler este relatório" (board request 07/12/2026, item 8a).
 * One copy for the screen (open on every visit, closable with one click)
 * and the PDF, so the two never drift apart.
 *
 * The text speaks to the evaluatee ("você"); the feedback owner's page
 * says above it that "você" means the person being evaluated.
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
    text: "Logo abaixo estão os pontos em que o grupo te vê mais forte, os que ficaram com as médias mais baixas e as perguntas em que a sua visão mais se afastou da do grupo. São os melhores lugares para começar a conversa de devolutiva.",
  },
  {
    title: "Como as notas são agrupadas",
    text: "As notas vão de 1 a 5. Cada média junta as respostas de um grupo de avaliadores, e nenhum grupo aparece com menos de 3 pessoas; grupos pequenos são somados a outros, por isso você pode ver nomes como “Pares + Líderes”. Nos gráficos, ▼ marca a média dos avaliadores e ▲ a sua autoavaliação.",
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
