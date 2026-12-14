# COMMENTS_RISK.md

> Comentários são a parte mais valiosa de uma avaliação 360. O Sonar **não guarda vínculo entre você e o que você escreve** e embaralha os comentários antes de exibir — o único fator que a arquitetura não controla é o **seu estilo de escrita**. Este documento explica como escrever um comentário útil sem que ele possa ser atribuído a você. É a fonte de verdade da página `/docs/comments-risk` (mantê-los em sincronia).

---

## Como o estilo de escrita pode te identificar

A arquitetura do Sonar garante anonimato no plano técnico (ver [ANONYMITY.md](./ANONYMITY.md)): nenhum vínculo é armazenado entre uma resposta e quem a enviou. Mas texto livre carrega a forma, não só o conteúdo — e quem lê o relatório pode tentar reconhecer a autoria pela forma. Os sinais mais comuns:

1. **Bordões e gírias** — expressões que você usa no dia a dia e as pessoas associam a você.
2. **Referências factuais específicas** — "você me ajudou naquele bug em fevereiro" aponta direto para quem viveu o episódio.
3. **Marcas de estilo** — regionalismos, pontuação peculiar, frases muito curtas ou muito longas.

O risco é maior em **ciclos pequenos** (3–5 respondentes por avaliado), onde reconhecer dois ou três estilos já ajuda a deduzir o resto.

## Como escrever um comentário útil

Um comentário útil tem três partes:

1. **O comportamento** que você observou, como um padrão (não um episódio com data).
2. **O impacto** dele no trabalho ou no time.
3. **Uma sugestão** do que manter ou mudar.

Exemplo: “Costuma avisar dos atrasos só no dia da entrega, o que deixa o time sem tempo de replanejar. Avisar assim que perceber o risco ajudaria muito.”

Falar do padrão, e não de um episódio específico, também protege o seu anonimato (veja abaixo).

### O filtro de comentários

Ao responder, o Sonar recusa comentários que não passam numa verificação de qualidade: menos de 20 caracteres, letra ou trecho repetido, sequência de teclado, texto sem palavras de verdade ou igual ao de outra pergunta. Siglas, abreviações curtas, números e links passam (regras afrouxadas em 09/12/2026), e o campo aceita até 999 caracteres. O aviso aparece no próprio campo, e o envio fica bloqueado até a correção; as outras respostas continuam na tela. **O texto recusado não é guardado em lugar nenhum**: nem no banco, nem em log, nem na trilha de auditoria. A mesma verificação roda no servidor (`src/lib/evaluations/comment-quality.ts`).

## Como escrever um comentário anônimo

1. **Normalize o texto com uma IA.** Escreva o que quer dizer e peça a uma IA (ChatGPT, Claude…) que reescreva em linguagem neutra e impessoal. É a forma mais simples de apagar o estilo sem perder o conteúdo (prompt abaixo).
2. **Foque no comportamento, de forma geral.** "Poderia comunicar prazos com mais antecedência" protege mais do que "não me avisou do atraso na sprint passada".
3. **Evite bordões, gírias e regionalismos.** Prefira frases completas e linguagem comum.
4. **Evite fatos que só você viveu.** Episódios específicos, datas e projetos pontuais são auto-identificadores.

### Prompt de normalização (copie e cole)

> Reescreva o texto de feedback abaixo mantendo o conteúdo e o tom respeitoso, mas removendo qualquer marca de estilo pessoal: elimine gírias, bordões, regionalismos e referências a fatos ou episódios específicos que possam identificar quem escreveu. Use linguagem neutra, impessoal e em frases completas. Devolva apenas o texto reescrito.
>
> Texto: [cole seu comentário aqui]

## O que o Sonar pode e não pode fazer

**Pode** (e faz):
- Não armazenar vínculo entre comentário e autor.
- Embaralhar a ordem dos comentários antes de exibir, eliminando ordem de submissão como pista.
- Agrupar comentários de classes com poucos respondentes para não revelar o papel do autor.
- Orientar o respondente (esta página) antes do envio.

**Não pode**:
- Reescrever o texto do respondente automaticamente (introduziria custo, dependência de IA na rota crítica e risco de distorcer o feedback). Por isso a normalização é uma orientação, não um passo forçado.
- Detectar se um texto é auto-identificador (problema duro de NLP, sem garantia).

## Se você administra o ciclo

O ciclo tem dois controles, independentes (Tela 1 do wizard):

- **Comentários obrigatórios por pergunta**: toda pergunta com campo de comentário exige um texto.
- **Comentário obrigatório por seção** (desde 14/12/2026): cada seção termina com um campo sobre a seção como um todo. Ele sempre existe nos ciclos novos; o controle decide se é obrigatório.

Obrigar por seção pede menos texto que obrigar por pergunta (um por seção em vez de um por pergunta), então expõe menos o estilo de quem escreve; ainda assim é texto obrigatório, e o que segue vale para os dois.

Tornar comentários obrigatórios é um trade-off legítimo:

- **Ganho**: mais material qualitativo no relatório, sem "comentários vazios" porque era opcional.
- **Custo**: em respostas curtas e obrigatórias, o estilo pessoal fica mais visível — especialmente em ciclos com poucos respondentes por classe.

Se ativar a obrigatoriedade, **comunique à equipe com antecedência** e **aponte estas orientações**.

**O filtro e o estilo de escrita (decisão 07/12/2026).** O filtro exige um mínimo de texto, e texto mais longo dá mais material de estilo, o que aumenta o risco de identificação. A estrutura comum do guia (comportamento → impacto → sugestão) puxa no sentido contrário: comentários escritos no mesmo formato se parecem mais entre si. Por isso o guia pede o comportamento como padrão, sem episódio datado, e a normalização com IA continua recomendada. Em ciclos grandes (10+ respondentes por avaliado) ou em feedback de desenvolvimento, o trade-off costuma valer; em ciclos pequenos com peso na carreira, considere manter os comentários **opcionais**, reforçando que ajudam muito o avaliado.

---

## Última atualização

14/12/2026: comentário no fim de cada seção, com obrigatoriedade própria. 09/12/2026: filtro de comentários afrouxado (siglas no plural, abreviações, números e links passam) e limite de 999 caracteres por comentário. 08/12/2026: guia "comportamento → impacto → sugestão", filtro de comentários e o trade-off com o estilo de escrita.

02/06/2026.
