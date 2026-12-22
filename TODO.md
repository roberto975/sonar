# TODO

> Itens que apareceram durante o desenvolvimento e não bloqueiam o roadmap.
> Cada um tem contexto suficiente pra retomada futura.
>
> **Trabalho em andamento** (terceira rodada da diretoria, 21/12/2026): implementada nos PRs #110 a #118. Falta aplicar a M0047, mergear na ordem e rodar o ciclo de teste; a ordem e o roteiro estão na primeira seção abaixo. A segunda rodada (14/12/2026) está em produção e também espera o ciclo de teste, com o roteiro na seção seguinte. As decisões de arquitetura das duas estão no `CLAUDE.md` §6.

---

## Terceira rodada da diretoria (21/12/2026) — implementada; falta aplicar a M0047, mergear e testar

Depois da segunda apresentação, a diretoria pediu cinco mudanças. As
decisões estão no `CLAUDE.md` §6 (itens 9 a 13).

| Pedido | Entrega | PRs |
|---|---|---|
| 1. Liberação antecipada | Na página da devolutiva, o responsável pelo feedback libera o relatório daquela pessoa antes da data do ciclo; sem quórum, libera o aviso. Quem não for liberado lê na data (M0047) | #113, #114, #115 |
| 2. Placar de devolutivas | Seção "Devolutivas" na página do ciclo: "3 de 6" por responsável, sem nomes de avaliados | #116 |
| 3. Lembrete por e-mail | Cron das 8h de Brasília, só em D-3, D-2 e D-1 da data de liberação, só para quem ainda tem alguém por liberar | #117 |
| 4. Convergências | No relatório e no PDF, entre as oportunidades e as divergências | #111 |
| 5. Segundo administrador | Ação "Tornar admin" em Colaboradores, exclusiva do `super_admin`, com linha na trilha | #112 |

O registro da rodada é o #110; este roteiro fecha a fila (#118).

### Ordem para colocar no ar

1. Mergear **#110, #111 e #112**, nessa ordem. Não dependem do banco.
2. **Aplicar a M0047**, com o checkout no branch `feat/report-releases-m0047`
   (ou em qualquer branch posterior da fila, que também contém a migration):
   - `npm run db:migrate:dev` e `npm run db:check:dev`: termina sem erro,
     com a linha "M0047 OK" e "sonar_app grants on public: 84 rows";
   - ponto de restauração: um branch do Neon criado a partir de produção;
   - `npm run db:migrate` e `npm run db:check`, com o mesmo resultado.
3. Mergear **#113, #114, #115, #116, #117 e #118**, nessa ordem. Cada PR foi
   aberto em cima do anterior; depois de cada merge o seguinte pede "Update
   branch" (regra do repositório) e os checks verdes.
4. Na Vercel, conferir que a aba "Cron Jobs" lista dois crons:
   `/api/cron/daily` (`0 3 * * *`) e `/api/cron/feedback-reminders`
   (`0 11 * * *`).
5. Pedido 5: como `super_admin`, em Colaboradores, "Tornar admin" na linha
   do Raul. Se ele ainda não tem cadastro, cadastrar como colaborador antes
   (ele recebe o onboarding); a promoção não espera o onboarding.
6. Ciclo de teste pelo roteiro abaixo.

**Não inverter os passos 2 e 3.** Do #114 em diante o código lê
`report_releases`: sem a tabela, as páginas de relatório e o dashboard
falham. A migration é aditiva, então aplicá-la antes do deploy não muda
nada no que está no ar.

### O que já foi conferido, e o que não foi (22/12/2026)

- Em cada PR: `npx tsc --noEmit`, `npm run lint`, `npm test` (375 testes no
  fim da fila) e `npm run build`.
- Num Postgres 18 local e descartável, com os papéis `neondb_owner` e
  `sonar_app` criados à mão: as 48 migrations aplicam em ordem num banco
  limpo; a seção M0047 do `db:check` rodou como está no arquivo e passou; as
  consultas do placar e do lembrete devolveram o esperado sob as policies.
- **Não conferido:** nenhuma tela foi aberta em navegador; nenhum e-mail foi
  enviado; o layout do PDF não foi visto (só o texto por página); a
  migration não foi aplicada no `dev` nem em produção; os crons não rodaram
  na Vercel. É o que o roteiro abaixo cobre.

### Decisões de texto e limites que ficaram registrados

- **"em DD/MM, ou antes", e não "até DD/MM".** O plano falava em trocar os
  textos para "até DD/MM"; em português isso também se lê como "disponível
  só até essa data".
- **O avaliado sem quórum continua vendo "Disponível em DD/MM ou antes" até
  a liberação**, como se houvesse relatório. Dizer antes que não houve é o
  que a liberação do aviso faz, e é o responsável quem decide a hora.
- **O placar conta cliques.** O Sonar não verifica se a conversa de
  devolutiva aconteceu, e a tela diz isso.
- **Se o e-mail da liberação falhar, a liberação vale.** A tela pede ao
  responsável que avise a pessoa e a trilha registra `emailSent: false`.
  Não há reenvio automático por pessoa.
- **Depois de promovido, o novo admin entra de novo.** A sessão é
  reconferida no banco a cada 5 minutos e a troca de papel a encerra.
- **Avaliado desativado** não entra na contagem do lembrete, mas entra no
  total do placar (a linha dele em `cycle_evaluatees` é do ciclo).
- **A trava de "só o `super_admin` promove" está na aplicação.** O trigger
  no banco está na migration de travas (M0048, abaixo).

**Quando o roteiro passar, esta seção vai para "Resolvidos".**

### Roteiro do ciclo de teste

Um ciclo só, com o mesmo elenco do roteiro da segunda rodada (seção
seguinte), para os dois roteiros caberem no mesmo ciclo. Marque cada item
ao conferir.

**Elenco:** L é responsável pelo feedback de A, B e C.

- **A**: L e 2 pares respondem. Tem relatório. L libera antes da data.
- **B**: L e 3 pares respondem. Tem relatório. L **não** libera.
- **C**: L e 2 pares, dos quais um não responde. Sem relatório. L libera o
  aviso.
- A, B e C respondem a autoavaliação (as convergências precisam dela).

**Datas:** os três lembretes saem às 8h de D-3, D-2 e D-1, e o ciclo
precisa estar encerrado antes das 8h de D-3. Na Tela 1, escolha a
liberação de modo que D fique pelo menos 4 dias depois do dia em que você
vai encerrar o ciclo pelo botão.

#### 0. Antes do ciclo

- [ ] `npm run db:check` em produção termina sem erro, com "M0047 OK".
- [ ] A Vercel lista os dois crons.
- [ ] **Tornar administrador:** como `super_admin`, a linha de um
      colaborador ativo mostra "Tornar admin", e a confirmação diz o que um
      administrador lê. Depois do clique, o selo vira "Admin" e aparece o
      aviso "A pessoa agora é administradora da empresa". Como admin da
      empresa, o botão não existe.
- [ ] A pessoa promovida é desconectada em até 5 minutos e, ao entrar de
      novo, cai na área administrativa.
- [ ] Trilha externa: `account.admin_granted` com quem promoveu, quem foi
      promovido e a empresa.

#### 1. Encerrar o ciclo

Depois das respostas, encerre pelo botão "Encerrar ciclo".

- [ ] **E-mail a L:** "Você é responsável pela devolutiva de 3 pessoas. Há
      relatório para 2 delas; para a outra, não houve respondentes
      suficientes…", com a data e a frase sobre liberar antes.
- [ ] **E-mail a A, B e C:** "O resultado da sua avaliação fica disponível
      no Sonar em DD/MM, ou antes, se quem conduz a sua devolutiva liberar
      depois da conversa."
- [ ] **A, B e C em "Meus relatórios":** "Disponível em DD/MM ou antes". A
      página do relatório diz "Seu relatório fica disponível em DD/MM, ou
      antes".
- [ ] **L em "Devolutivas":** A e B com "a pessoa lê o próprio relatório em
      DD/MM, ou antes, se você liberar" e "Abrir relatório"; C com "a
      pessoa só fica sabendo em DD/MM que não houve relatório, ou antes, se
      você liberar o aviso" e "Abrir devolutiva".
- [ ] **Placar:** a página do ciclo mostra a seção "Devolutivas" com
      "L — 0 de 3" e "Total: 0 de 3", sem nenhum nome de avaliado.

#### 2. Liberar A (com relatório)

- [ ] L abre a devolutiva de A: painel "Liberar o relatório antes da
      data", com o botão "Liberar relatório para A".
- [ ] O clique pede confirmação e avisa que não pode ser desfeito.
- [ ] Depois: o painel vira "Relatório liberado em DD/MM" e o botão some;
      na lista, "liberado por você em DD/MM".
- [ ] A recebe o e-mail "seus resultados do ciclo … estão disponíveis" e
      abre o relatório e o PDF **antes da data**.
- [ ] Trilha externa: `report.report_released_early` com `hasReport: true`
      e `emailSent: true`.

#### 3. Liberar o aviso de C (sem quórum)

- [ ] L abre a devolutiva de C pelo link "Abrir devolutiva": o aviso de que
      não houve relatório e o painel "Liberar o aviso antes da data", com
      "Liberar aviso para C".
- [ ] Depois do clique: "Aviso liberado em DD/MM".
- [ ] C recebe o e-mail "Desta vez não foi possível gerar o seu relatório"
      e passa a ver "Quórum insuficiente", com o aviso na página.
- [ ] Trilha externa: a mesma linha, com `hasReport: false`.

#### 4. Quem não foi liberado, e quem não é o responsável

- [ ] B continua em "Disponível em DD/MM ou antes" e não abre o relatório.
- [ ] **Placar:** "L — 2 de 3", "Total: 2 de 3".
- [ ] Um admin que não é o responsável de A não abre
      `/devolutivas/<ciclo>/<A>` (página não encontrada).
- [ ] Se o admin que testa for avaliado no ciclo e o responsável dele
      liberar: a linha "Seu relatório: DD/MM" da página do ciclo dá lugar
      ao botão do PDF, e a linha dele na planilha de notas aparece
      completa.

#### 5. Convergências

No relatório de A (pela devolutiva de L ou pelo próprio A, já liberado).

- [ ] Entre "Oportunidades" e as divergências aparece "Sua visão e a do
      grupo: convergências", com "Em N de M perguntas, a sua autoavaliação
      ficou a até meio ponto da média dos avaliadores" e até 3 perguntas.
- [ ] Cada uma mostra "Você X · Avaliadores Y", com no máximo 0,5 de
      distância. Nenhuma pergunta aparece também em "divergências".
- [ ] **PDF:** a mesma lista na página dos destaques. Com perguntas longas,
      o bloco das divergências passa inteiro para a página seguinte:
      nenhum bloco cortado entre páginas. Esta é a primeira conferência
      visual do PDF com o bloco novo.

#### 6. Lembretes (D-3, D-2 e D-1, às 8h)

L ainda deve a liberação de B.

- [ ] **D-3:** L recebe "os relatórios do ciclo … abrem em 3 dias", com
      "1 pessoa que ainda não liberou" e nenhum nome.
- [ ] **D-2 e D-1:** o mesmo, com "em 2 dias" e "amanhã".
- [ ] Em D-4 e em D, nenhum lembrete.
- [ ] Um responsável sem ninguém por liberar não recebe nada.
- [ ] Trilha externa: uma linha `cron.feedback_reminders_run` por dia; fora
      da janela, com `cycles: 0`.
- [ ] (Opcional) Botão "Run" da Vercel no mesmo dia, depois das 8h: não
      reenvia. Antes de usar, `node --env-file=.env.local
      scripts/smoke-cron-preview.mjs` mostra, no passo 5, o que sairia.

#### 7. Na data

- [ ] B recebe o e-mail de resultados e abre o relatório.
- [ ] A e C **não** recebem um segundo e-mail.
- [ ] A página do ciclo passa a dizer "Desde DD/MM todos leem o próprio
      relatório", e o placar fica como registro ("L — 2 de 3").
- [ ] Na devolutiva de B, o painel de liberação não aparece mais, e a
      lista mostra "a pessoa lê o próprio relatório desde DD/MM".

---

## Segunda rodada da diretoria (14/12/2026) — em produção, aguardando o ciclo de teste

Depois da apresentação do sistema, a diretoria pediu cinco mudanças. Uma
delas desfaz um pedido da primeira rodada (a avaliação identificada do
responsável pelo feedback, M0043). As decisões estão no `CLAUDE.md` §6.

| Pedido | Entrega | PRs |
|---|---|---|
| 1. Todos os avaliadores anônimos | O responsável pelo feedback avalia no meio dos anônimos e continua lendo o relatório; os mínimos são contados sem a resposta dele (M0045) | #101, #102, #103 |
| 2. Introdução antes da avaliação | Tela "Antes de começar" com a declaração; propósito obrigatório na Tela 1 | #99 |
| 3. Comentário por seção | Campo no fim de cada seção, opcional ou obrigatório por ciclo (M0046) | #104, #105, #106 |
| 4. Nome, cargo e período em evidência | Cabeçalho fixo da avaliação | #99 |
| 5. Prefácio no PDF | Período, propósito e "Como ler" antes de qualquer dado | #100 |

Já conferido em 14/12/2026: M0045 e M0046 aplicadas, e `npm run db:check`
sem erro no branch `dev` e em produção, com as linhas "M0042 OK", "M0043
OK", "M0045 OK" e "M0046 OK". Isso cobre a estrutura do banco, as policies
e os gatilhos. Falta o que só um ciclo de verdade mostra: as telas, o PDF e
o caminho completo. É o roteiro abaixo.

**Quando o roteiro passar, esta seção vai para "Resolvidos".**

### Roteiro do ciclo de teste

Um ciclo só, com três avaliados montados para cair em três resultados
diferentes. Marque cada item ao conferir.

**Elenco sugerido** (cinco pessoas além de quem administra):

- **L**, líder direto de A, B e C no cadastro. Será o responsável pelo
  feedback dos três.
- **A**: avaliado por L e 2 pares. Resultado esperado: um grupo "Geral".
- **B**: avaliado por L e 3 pares. Resultado esperado: um grupo nomeado.
  Se o admin que conduz o teste for um desses pares, o roteiro cobre também
  o "Você avaliou".
- **C**: avaliado por L e 2 pares, dos quais **um não responde**. Resultado
  esperado: sem relatório.
- Todos com cargo preenchido; um modelo com pelo menos 2 seções.

#### 1. Criar o ciclo (wizard)

- [ ] **Tela 1, propósito:** o campo "Propósito do ciclo" mostra o texto de
      exemplo e não deixa avançar vazio nem só com espaços.
- [ ] **Tela 1, comentários:** há dois controles, "Comentários obrigatórios
      por pergunta" e "Comentário obrigatório por seção". Marcar qualquer um
      mostra o aviso de risco de estilo de escrita. Para o teste, marque o
      de seção.
- [ ] **Tela 3:** marque "Pares" e "Líderes".
- [ ] **Tela 5, sugestão:** L já vem como avaliador em "Líderes" de A, B e C
      e como responsável pelo feedback dos três; na lista de avaliadores, o
      nome dele aparece com "(responsável pelo feedback)".
- [ ] **Tela 5, mínimo:** com L e só 1 par num avaliado, a tela não salva
      ("precisa de pelo menos três avaliadores") e a prévia diz que são
      necessários 2 além do responsável.
- [ ] **Tela 5, prévia do agrupamento:** A (L + 2 pares) mostra "Geral
      (Pares + Líderes) (3)"; B (L + 3 pares) mostra "Pares + Líderes (4)".
- [ ] **Tela 5, líder fora:** tirar L dos avaliadores de alguém mostra
      "Líder direto fora desta avaliação" no card, sem impedir de seguir.
      Recoloque-o.
- [ ] **Tela 6:** o resumo mostra "Comentário por seção: Obrigatório" e, em
      cada avaliado, "Responsável pelo feedback: L (também avalia)".
- [ ] **Rascunho antigo** (se houver um salvo antes de 14/12, sem
      propósito): a Tela 6 mostra "Explique o propósito do ciclo (Tela 1)" e
      não inicia.

#### 2. Convite e introdução

- [ ] **Convite:** o e-mail traz o propósito, o período e o prazo, e não
      fala em avaliação identificada (L inclusive).
- [ ] **Antes de começar:** "Responder" abre a introdução com o nome, o
      cargo, o período avaliado e o propósito em letras grandes, o número de
      perguntas e o prazo, mais o aviso "Cada seção termina com um
      comentário obrigatório".
- [ ] **Declaração:** "Iniciar avaliação" só habilita com a caixa "Declaro
      que li e entendi o período avaliado e o propósito desta avaliação"
      marcada. Recarregar a página volta à introdução.
- [ ] **Autoavaliação:** a introdução diz "Esta é a sua autoavaliação", com
      o nome e o cargo da própria pessoa.

#### 3. Responder

Respondem: todos os avaliadores de A e de B, as três autoavaliações, e, em
C, apenas L e um dos pares.

- [ ] **Cabeçalho:** nome, cargo e período avaliado aparecem com o mesmo
      destaque e continuam visíveis ao rolar e ao trocar de seção. Conferir
      também no celular, onde o cabeçalho ocupa mais altura.
- [ ] **Aviso de anonimato:** diz quem lê o relatório e que o responsável
      pode ser um dos avaliadores, caso em que o relatório só existe com 2
      respostas além da dele.
- [ ] **L respondendo:** vê o aviso de anonimato comum, não o de "avaliação
      identificada", e tem **uma** avaliação por pessoa.
- [ ] **Comentário de seção obrigatório:** cada seção termina com
      "Comentário sobre a seção"; a aba só ganha o ✓ depois dele; "Enviar
      avaliação" sem ele leva à primeira seção incompleta, sem apagar nada.
- [ ] **Filtro:** no comentário de seção, menos de 20 caracteres, "kkkkk" ou
      o mesmo texto de um comentário de pergunta ficam em vermelho e
      bloqueiam o envio.
- [ ] **Autoavaliação:** o campo de seção também aparece, sem o "?" de
      orientação de anonimato.

#### 4. Encerrar

Encerre pelo botão "Encerrar ciclo".

- [ ] **Home do admin:** A e B mostram "Relatório disponível"; C mostra
      "Quórum insuficiente" (L e mais 1 pessoa responderam).
- [ ] **Página do ciclo:** A tem "Baixar PDF"; na linha de quem o admin
      avaliou sem ser o responsável (B, se ele foi um dos pares) aparece
      "Você avaliou" no lugar do botão.
- [ ] **Planilha de notas:** a coluna "Situação" segue o mesmo resultado
      (C: "Sem quórum (anonimato)").
- [ ] **E-mails:** L recebe "relatórios para a sua devolutiva"; os avaliados
      recebem o aviso com a data de liberação.

#### 5. Relatório e PDF

L lê em "Devolutivas"; o admin baixa o PDF de quem ele não avaliou. O
avaliado só lê na data de liberação.

- [ ] **Devolutivas:** L abre os relatórios de A e de B mesmo tendo avaliado
      os dois.
- [ ] **Composição:** A mostra um único grupo "Geral (Pares + Líderes) (3)";
      B mostra "Pares + Líderes (4)". Não há "Responsável pelo feedback:
      Nome" em lugar nenhum.
- [ ] **Como ler:** diz que todos os avaliadores são anônimos, inclusive o
      responsável pelo feedback.
- [ ] **Comentários sobre a seção:** aparecem no fim de cada seção, sem
      nome; o da autoavaliação vem rotulado. A nota final não muda por causa
      deles.
- [ ] **Filtro por grupo** (opcional: este elenco não gera relatório com 2
      grupos; para ver, dê a B também 3 liderados): deixa só os comentários
      de seção do grupo escolhido.
- [ ] **PDF, prefácio:** a página 2 traz o período avaliado, o propósito e
      "Como ler este relatório", sem nenhuma nota, média ou contagem. Os
      destaques começam na página 3.
- [ ] **PDF, layout:** nenhum bloco cortado entre páginas; o prefácio cabe
      numa página com um propósito de 500 caracteres; "Comentários sobre a
      seção" fecha cada seção; os detalhes da pesquisa trazem "Comentário
      por seção: Obrigatório". Esta é a primeira conferência visual do PDF
      desde 08/12.
- [ ] **Avaliado na data de liberação:** lê o mesmo relatório.

#### 6. Ciclos anteriores

- [ ] **Relatório de um ciclo encerrado antes de 14/12:** se o responsável
      respondeu, continua com a avaliação identificada dele ("Responsável
      pelo feedback: Nome") e com o "Como ler" que fala dela; não tem
      comentários de seção; o PDF ganha o prefácio.
- [ ] **Ciclo ativo iniciado antes de 14/12** (se houver): o formulário não
      mostra o campo de seção, e, sem propósito, a introdução mostra só o
      período.

---

## Trilha de banco — ativável por upgrade do Neon (pós-lançamento)

A trilha de auditoria **app-level** está no ar (Better Stack, 2026-06-11
— ver Resolvidos + ANONYMITY.md §3.11). O que resta é a trilha de
**banco**, deliberadamente roadmap porque depende de tier do Neon:

1. **Export de eventos de conexão** (plano Scale, integração
   OpenTelemetry, Beta): aponta o OTLP pro Better Stack e conexões
   fora do padrão da aplicação viram evento externo. **Ativar junto
   do lançamento comercial** (compromisso público do §3.11) — o Scale
   é pay-as-you-go (~US$ 10–25/mês no nosso volume estimado).
2. **`pgaudit`** (captura statement-level, inclusive SQL ad-hoc de
   operador): no Neon é arranjo coordenado com o time deles (trilha
   HIPAA/tier alto). Avaliar quando a receita justificar.

Antes do lançamento: subir a retention da source `sonar-audit` no
Better Stack pra 90 dias (hoje free tier, 3 dias — dev) e virar o
bundle pago (~US$ 30/mês). Convidar o cliente (Jobin) como membro
read-only quando pedir auditoria.

---

## Pendências pré-repo-público — todas resolvidas (12/06/2026)

Bloqueios de **abrir o repositório no GitHub** (Sprint 4 paralelas do
ROADMAP). Mantidos como registro; nenhum aberto.

### README real — resolvido (PR #64)

README completo conforme CLAUDE.md §2.4: problema, modelo de
confiança, por que open source, passo-a-passo de auditoria, stack,
como rodar local.

### LICENSE — resolvido (PR #64)

AGPL-3.0 commitada (texto integral) + `"license": "AGPL-3.0-only"` no
package.json. Decisão registrada no CLAUDE.md §6.

### Varredura de segredos no histórico git — resolvida (12/06/2026)

gitleaks 8.21.2 sobre o histórico COMPLETO da main pós-merges finais:
**zero leaks**. Os 2 incidentes registrados (12-13/05/2026) foram
rotacionados na época e confirmou-se que nenhum valor real ficou em
commit/diff. Conhecido e aceito: `robertoserraglio@gmail.com` aparece
no histórico (autoria de ~190 commits + README/landing) — é contato
público, não credencial; decisão de Roberto em 12/06/2026.

---

## Dívidas técnicas

### Limitador de tentativas: a falha aberta deixa rastro (09/12/2026)

O `checkRateLimit` libera o pedido quando o limitador não responde (falha
aberto por decisão de projeto: `src/lib/security/rate-limit.ts`). Até
09/12/2026 essa falha só aparecia no log da Vercel, então o freio podia
ficar desligado sem ninguém ver.

- **O que mudou:** enquanto o limitador não responde, ou quando o deploy
  de produção está sem as credenciais dele, a trilha externa recebe
  `security.rate_limit_unavailable` (uma linha por escopo a cada 10 minutos
  por instância). O log da falha traz só nome e código do erro, porque a
  mensagem de erro do cliente cita a chave (IP e, no login, o e-mail).
- **Como conferir que o limitador está de pé:** seis logins errados em
  menos de um minuto no mesmo e-mail; o sexto mostra "Muitas tentativas em
  sequência".
- **Decisão em aberto:** manter o login falhando aberto (disponibilidade)
  ou recusar o login quando o limitador cai.

### Migration de travas (M0048): o que hoje está só na aplicação (revisão de 09/12/2026)

Saíram da revisão de 09/12/2026. As correções daquele dia foram feitas sem
migration, para entrar antes do ciclo de teste; estas ficam para um PR
próprio, com revisão do worker de fechamento e aplicação em `dev` antes de
produção. Era a "M0045" deste arquivo até 14/12/2026 e a "M0047" até
22/12/2026; os números 0045 e 0046 ficaram com a segunda rodada da
diretoria e o 0047 com a terceira (acima).

1. **Vínculo buffer ↔ avaliador para quem lê o banco** (`ANONYMITY.md`
   §3.11). Encurtar a janela:
   - `cycle_assignments.completed_at` e `updated_at` gravados só com a
     data (hoje guardam o instante do envio);
   - regravar o buffer dos ciclos ativos no cron diário: linhas novas, em
     outra transação e em outra ordem, para o identificador de transação
     em comum durar no máximo um dia. Mexe no worker privacy-critical:
     precisa de teste que prove que nenhuma resposta se perde;
   - reduzir a retenção de histórico do Neon ao mínimo operacional
     (configuração do projeto, não é código).
2. **E-mail imutável para o admin, também no banco.** Hoje a trava está em
   `updateMember`; a policy `users_admin_company_scope` ainda permitiria o
   UPDATE. Trigger nos moldes do `enforce_member_self_update_columns`
   (M0032): com `app.current_user_role = 'admin'`, `email` (e `role`) não
   mudam.
3. **`cycles.report_release_at` imutável depois da ativação.** Hoje nada
   grava a coluna fora do rascunho; falta o trigger, como o de
   `self_assessment_disclosed` (M0038).
4. **Nenhuma avaliação identificada nova, também no banco** (segunda rodada
   da diretoria, 14/12/2026). Depois do PR 5 da fila acima, a aplicação
   deixa de criar a avaliação do responsável na categoria `feedback_owner`;
   a M0045 só afrouxa os gatilhos, para não quebrar a ativação entre a
   migration e o deploy. Falta o gatilho que recusa uma atribuição nova
   nessa categoria. Entra quando o último ciclo ativado no modelo
   identificado estiver encerrado.

(O item 4 original, os comentários de catálogo desatualizados pela M0043,
passou para a M0045, que reescreve os mesmos objetos.)

5. **Configuração de comentários imutável depois da ativação.**
   `cycles.comments_required` e `cycles.section_comments` (M0046) só são
   gravadas pela Tela 1, com o ciclo em rascunho; nada no banco impede uma
   troca com o ciclo em andamento, que mudaria o formulário no meio das
   respostas. Trigger como o de `self_assessment_disclosed`.

### Anotado na revisão de 09/12/2026 (sem data)

- **Aviso ao sair da avaliação por link interno.** Fechar a aba ou
  recarregar pede confirmação; clicar no logo, em Configurações ou em Sair
  não pede, e as respostas se perdem. Decisão de 09/12: comportamento
  aceito (sair da página zera o progresso); um `confirm` nos links
  internos fica como melhoria.
- **Aviso por e-mail ao trocar a senha em Configurações**, como o reset
  já faz ("sua senha foi alterada").
- **Ressalva de poucos respondentes**: o texto está copiado na tela e no
  PDF com redações diferentes ("além de você" / "além da autoavaliação");
  unificar num módulo, como o "Como ler".
- **`formatMean`** repetido em sete arquivos do relatório.
- **Importação de colaboradores**: sem limite de linhas no parser do
  `.xlsx`; e-mails de onboarding enviados em série dentro da action.
- **Destaques do relatório**: o desempate segue só a posição da pergunta
  dentro da seção, não "seção, depois pergunta" como o comentário diz.

### Numeração de migrations (Sprint 1)

- **M0011** = `users.onboarding_completed` flag (Entregável 3).
- **M0012** = `create_onboarding_token` SECURITY DEFINER (4ª porta) +
  `CREATE OR REPLACE consume_onboarding_token` corrigindo o BLOCKER do
  modelo M0011 (guard `is_active=true` rejeitava todo onboarding;
  agora `already_onboarded`/`user_inactive` + seta
  `onboarding_completed`). Os 3 testes adiados da M0010 (T1-T3) +
  5 novos da M0012 (T4-T8) entram aqui no db:check.
- **M0012-app** = wiring de aplicação (gate separado): Resend
  (template + helper de envio), `createMember`/"Reenviar onboarding"
  chamando `generateOnboardingToken` + `create_onboarding_token` +
  e-mail, tela `/onboarding` (split-screen + form de setar senha +
  server action que consome). Smoke real ponta-a-ponta.
- **M0013** = threading de `user.name` pelo auth path (separado —
  concern distinto; ver entry própria abaixo).

### Latência do createMember sob pipeline de e-mail (M0012-app)

`createMember` agora faz: INSERT user (~50ms) + `create_onboarding_token`
(~50ms) + `sendEmail` via Resend (~500-2000ms, rede externa) →
total ~600ms-2s até o admin ver o flash de sucesso.

Trade-off aceito V1: cadastro é ação rara e consciente; o admin
entende que onboarding envolve "mandar e-mail"; o spinner do
`isPending` (useActionState) comunica processamento.

Otimização futura (Sprint 4 ou pós-launch): enviar e-mail
assíncrono (Vercel cron / Edge function / fila) — admin responde em
~100ms, e-mail entrega segundos depois, com observabilidade de
falhas async. Não bloqueia roadmap; observar em produção e priorizar
se admins reclamarem de lentidão.

### Invariante: raw onboarding token nunca em log (preservar)

Hoje o pipeline (createMember / resendOnboardingAction /
dispatchOnboarding / sendEmail) **não loga** o raw token —
verificado por inspeção. O raw existe só em 3 pontos: gerado em
memória, passado como parâmetro bind ao create_onboarding_token
(hasheado no SQL), e no corpo do e-mail. Os console.error logam
apenas reason/error_reason/erro-da-Resend.

É invariante deliberado (contrato do COMMENT de
create_onboarding_token; CLAUDE.md §7/§2.3). Risco se violado:
Vercel logs ficam acessíveis a quem tem permissão no projeto; raw
logado = consumível dentro da TTL de 72h (mitigado por one-shot +
TTL, mas log não deveria ser uma via).

Ao adicionar observabilidade (Sprint 4 — ex.: logger central
src/lib/logger.ts, métricas do pipeline): **logar token_id/hash,
nunca o raw**. Idealmente sanitização no logger central. Não há
ação pendente — entry é guarda contra regressão futura.

### Bulk actions na listagem de colaboradores (pós-launch)

Atualmente single actions (1 user por vez via botões inline).
Considerar bulk actions (checkbox por linha + ações em massa) se
feedback de admin pós-launch indicar necessidade real.

Caso de uso primário: desativação em massa pós-layoff (raro mas
real). Secundário: reenviar onboarding em massa (mais provável se
Resend tiver problema localizado).

Decisão de adiar (Sprint 1 dia 1): single resolve ~80% dos casos;
CSV import (dia 2) resolve admissão em massa (mais frequente que
demissão em massa); construir pra caso especulativo viola YAGNI;
validação via uso real > especulação. Revisitar após launch Jobin
se admin reportar fricção. Implementação envolve: estado de seleção
client-side, modal de confirmação listando afetados, server action
recebendo array de IDs, tratamento de erro parcial (rollback vs
best-effort).

### Padrão de dismiss do FlashMessage (Sprint 4 polimento)

Atualmente: auto-dismiss em 4s, sem dismiss manual. Identificado em
smoke pós-Gate 3B que auto-dismiss pode causar: miss-click se o user
está interagindo perto da posição do flash; info perdida se não
notar antes do dismiss.

Padrão proposto (híbrido):
- Flash de SUCESSO: auto-dismiss em 8-10s (mais longo) + botão "x"
  pra dismiss manual antecipado. Sucesso é informativo — OK sumir
  sozinho; quem quer fechar antes, fecha.
- Flash de ERRO: persiste até o user clicar "x". Erro exige leitura
  e provável ação — não pode sumir antes de registrar.

Implementação: botão "x" com aria-label no FlashMessage.tsx;
auto-dismiss condicional ao tipo (success/error já existe no mapa);
animação suave de aparecer/sumir (hoje é abrupto). Quando: Sprint 4
(auditoria + polimento pré-launch).

### Precisão de auditoria — M0011 set_config redundante sob BYPASSRLS

Descoberto na verificação pré-migrate da M0012 (queries de catálogo
em produção):

- `onboarding_tokens`: relrowsecurity=true, relforcerowsecurity=TRUE
- `users`: relrowsecurity=true, relforcerowsecurity=true
- `neondb_owner`: **rolbypassrls=TRUE**
- `sonar_app`: rolbypassrls=false

Implicação: BYPASSRLS no atributo do role ignora FORCE RLS. Migrations
rodam como `neondb_owner` → o backfill DML da M0011 **nunca precisou**
do `set_config('app.current_user_role','super_admin')` que o DO block
adicionou.

Status funcional: M0011 migrada e correta; DO block inócuo-redundante;
sem regressão. Status de auditoria (dívida): o header da M0011 + a
regra da CLAUDE.md §7 afirmam "FORCE RLS pega o owner, precisa
set_config" — premissa imprecisa pra `neondb_owner` (tem BYPASSRLS).
Auditor futuro seria induzido ao erro.

Correção (Sprint 4, varredura de auditoria pré-launch — **não mexer
agora**, mudança seria editorial):
- Header da M0011: "set_config é defesa em profundidade pra DML em
  tabela RLS-forçada SE rodado por role sem BYPASSRLS. Migrations
  rodam como neondb_owner (BYPASSRLS) e bypassam FORCE RLS por
  design — redundante aqui; mantido como defesa se BYPASSRLS for
  revogado no futuro."
- CLAUDE.md §7: nuance "DML em tabela FORCE RLS precisa set_config
  QUANDO rodado por role sem BYPASSRLS (sonar_app, roles read-only
  futuros). neondb_owner tem BYPASSRLS — bypassa. Manter set_config
  em migrations DML como defesa em profundidade, custo zero."

Inclinação: manter set_config + ajustar comments (defesa em
profundidade custo zero, protege contra hardening futuro que revogue
BYPASSRLS). Decisão final na Sprint 4.

### T2 (consume expired branch) — cobertura por revisão, não automação

db:check não exercita `WHEN tl.token_expires_at < NOW() THEN
'expired'` por design (sonar_app não pode criar token expirado;
NOW() é constante na txn). Mitigado por: identidade estrutural com
outros branches do CASE, claim re-check em `expires_at >= NOW()`, e
revisão humana do SQL. Aceito como cobertura parcial honesta
(princípio "db:check é 100% sonar_app" prevalece). Revisita se
Sprint 4 introduzir framework de teste com conexão privilegiada
isolada do db:check de produção (ex.: teste E2E separado).

### Colaboradores CRUD — melhorias deferidas (Sprint 4+)

Levantadas no Gate 3A do Entregável 3, nenhuma bloqueia o MVP:

- **Índice em `users.company_id`.** `listMembers` filtra por
  `company_id` (sempre, explícito p/ super_admin). Sem índice hoje;
  volume V1 é trivial, mas adicionar índice quando o número de
  colaboradores por empresa crescer. Migration simples quando
  justificar.
- **`unaccent` para busca com acentos.** `listMembers` usa ILIKE
  simples (accent-sensitive): "joão" não casa "joao". Adicionar a
  extension `unaccent` + índice funcional quando o volume justificar.
  Comment `TODO` em `actions.ts` (`listMembers`).

### Drizzle não rastreia objetos não-tabela (functions, triggers, RLS)

Drizzle não rastreia funções/triggers/policies/RLS — só tabelas e
colunas. Toda lógica não-tabela (`set_updated_at`, max_users trigger,
RLS policies, etc.) vive como SQL manual escrito direto nas migrations
geradas. Quando acumular ~3 itens manuais, considerar reorganizar:
talvez um marcador no nome do arquivo (`0002_users_with_trigger.sql`)
ou um diretório separado pra SQL manual versionado fora do Drizzle.
Decidir depois — sistema atual funciona.

### 6 vulnerabilidades moderate em devDependencies (`drizzle-kit`)

Detectadas no `npm install` de `drizzle-kit` em 12/05/2026. Vêm dos pacotes
`@esbuild-kit/esm-loader` e `@esbuild-kit/core-utils`, marcados como
deprecated pelo próprio mantenedor (foram absorvidos pelo `tsx`) e
empacotados internamente pelo `drizzle-kit`. **Só roda em devDep** (geração
de migrations local / CI), nunca em runtime de produção.

Próxima ação: rodar `npm audit` quando o `drizzle-kit` liberar versão que
substitua o `esbuild-kit` por `tsx`. Sem ação imediata.

### Alertas sem correção compatível — triados, nenhum alcançável (atualizado 09/12/2026)

A atualização de 08/12 (Next 16.4.5, Auth.js beta.32 + `@auth/core`
0.41.3, zod, ws, vite/vitest e as indiretas com correção compatível)
zerou os alertas de runtime alcançáveis. Os que sobram foram avaliados
um a um contra o uso real do Sonar:

- **Cadeia do `exceljs` 4.4.0** (prod; última versão, sem release desde
  2023). O Sonar só usa `workbook.xlsx.load(buffer)` (importação de
  colaboradores) e `workbook.xlsx.writeBuffer()` (modelo de importação
  e planilha de notas), e os dois passam pelo **JSZip, em memória**.
  - **unzipper ≤ 0.12.3** (Zip Slip, escrita de arquivo fora do
    diretório ao extrair; GHSA-2756-j7rr-9464): **corrigido em
    09/12/2026 por `overrides`**, com o `unzipper` 0.12.5 no lugar da
    0.10.14 que o exceljs pede. Já era inalcançável: só o leitor de
    streaming (`exceljs/lib/stream/xlsx/workbook-reader.js`) usa o
    pacote, e o ataque exige extrair para disco. Entrou mesmo assim
    porque era o único alerta "high" de produção e deixava o job
    `Audit (advisory)` vermelho em todo PR, o que esconderia um alerta
    novo. A troca só afeta o leitor de streaming;
    `src/lib/colaboradores/excel.test.ts` cobre a leitura e a escrita
    que o Sonar usa. O `unzipper` 0.12.5 traz um `require` do SDK da
    AWS dentro de um atalho de S3 que ninguém chama; o Node nunca
    executa essa linha, mas o bundler tenta resolvê-la e o build
    quebra. Por isso o exceljs deixou de entrar no bundle e é carregado
    pelo Node (`serverExternalPackages` no `next.config.ts`). As duas
    coisas saem juntas quando o exceljs sair do projeto ou passar a
    pedir uma versão corrigida.
  - **archiver / archiver-utils / zip-stream / glob ≤ 14.0.5**: só o
    escritor de streaming (`workbook-writer.js`) usa. Inalcançável.
  - **uuid < 11.1.1**: `v3()/v5()/v6()` não validam bounds quando o
    caller passa buffer externo (escrita parcial silenciosa). O Sonar
    nunca chama `uuid` diretamente (UUIDs nascem no Postgres/`crypto`),
    e o exceljs usa `v4()` em forma string, sem buffer externo.
    Inalcançável.
  - Próxima ação: avaliar a troca do exceljs (sem manutenção) na
    próxima mudança grande de importação/exportação Excel.
- **Cadeia do ESLint** (devDependencies): **cross-spawn < 7.1.0**
  (injeção de comando no Windows quando o comando recebe argumento não
  confiável; o ESLint não repassa entrada externa) e **minimatch**
  (via `@typescript-eslint/typescript-estree`). As versões corrigidas
  saíram há menos de 30 dias e chegam pelo Renovate depois do cooldown.
- **esbuild ≤ 0.24.2** (devDependencies — `drizzle-kit`/toolchain):
  CORS `*` no dev server do **`esbuild --serve`**, que nunca usamos —
  dev local é `next dev` (Turbopack); drizzle-kit/vitest usam esbuild
  só como transformador, sem servidor. Máquina de dev apenas.

Decisão: **não** forçar override de major no lockfile (risco de quebra
real > risco teórico); as correções chegam pelos bumps upstream via
Renovate (security advisories furam o cooldown de 30 dias). Exceção
única (09/12/2026): o `unzipper`, acima. O exceljs não tem versão nova
para o Renovate propor, e o risco de quebra fica num caminho que o
Sonar não usa. Re-avaliar
se o uso mudar — ex.: chamar `uuid` com buffers, usar as APIs de
streaming do exceljs (`WorkbookReader`/`WorkbookWriter`), ou servir via
esbuild.

### `enforce_max_users` sem `FOR UPDATE` — race em ±1

O trigger conta usuários ativos sem lock na linha de `companies`. Dois
INSERTs simultâneos podem ambos passar pelo check `count < cap` e
estourar o limite em 1. V1 tem volume baixíssimo e único admin
escrevendo, então aceitável.

Apertar quando criação de users em massa (importação CSV da Sprint 1)
for usada concorrentemente. Solução: trocar
`SELECT max_users FROM companies WHERE id = NEW.company_id`
por `SELECT max_users FROM companies WHERE id = NEW.company_id FOR UPDATE`
— serializa via row lock na empresa enquanto a transação está aberta.

### `users.password_hash` exposto via SELECT pela policy de member

A policy `users_member_read_company` permite SELECT em `users` da
própria empresa pra que membros possam ver colegas (necessário pra
tela de "você está avaliando: Fulano"). O `password_hash` entra junto
na superfície.

Mitigado em V1 por disciplina: Drizzle nunca consulta `password_hash`
exceto via `dbPublic` na rota de login, que vai por função
`SECURITY DEFINER` (ANONYMITY.md §3.8.1).

Status (12/05): a separação de roles foi feita antes do previsto em
Migration 0003 — `sonar_app` agora é o role da conexão da aplicação.
O `GRANT` em 0003 é table-level (todas as colunas, inclusive
`password_hash`), então essa dívida específica continua aberta. V1.1:
trocar `GRANT SELECT ON users TO sonar_app` por
`GRANT SELECT (id, name, email, role, company_id, is_active) ON users
TO sonar_app` — sem `password_hash`. A função `SECURITY DEFINER` do
login continua acessando o hash via privilégio elevado.

### CSP completa (script-src/style-src) com nonces

Os headers de segurança (2026-06-10) incluem `frame-ancestors 'none'`
mas NÃO uma CSP completa: o App Router injeta scripts/styles inline,
então uma policy estrita exige nonce por request wirado pelo proxy —
mudança com risco real de quebra que merece slice próprio com teste
(começar em Report-Only com endpoint de report). Contexto no header
de `next.config.ts`. Sem urgência pro MVP; revisitar pós-launch ou
se a auditoria de segurança externa pedir.

### Migrar `next-auth` pra versão stable quando sair de beta

Atualmente pinado em `5.0.0-beta.32` (pin exato, não caret — Auth.js
v5 tem histórico real de breaking changes entre betas). Quando a
versão stable v5.0.0 sair, atualizar com revisão consciente:

1. Ler release notes pra mudanças necessárias.
2. Bump em `package.json` (manter pin exato até confirmarmos
   estabilidade pós-stable, depois trocar pra `^5.0.0`).
3. Rodar `npm run build` + `npm run db:check` + smoke test do login.
4. Atualizar este TODO entry (mover pra "Resolvidos" com a data e o
   commit que fechou).

Provável que sem dor — a API v5 está madura e usada em produção por
projetos grandes mesmo em beta. Mas é o tipo de upgrade que vale ler
release notes antes de só bumpar.

### `users.email_verified` e `users.image` — placeholders pra Auth.js adapter compat

Ambas as colunas existem em `users` (adicionadas em M0008) apenas
porque o `@auth/drizzle-adapter` espera essas colunas na shape padrão
do adapter. Nenhuma é setada por V1 — sem fluxo de verificação de
email, sem feature de avatar.

Custo de tê-las: 2 colunas nullable em uma tabela com volume
baixíssimo (users de uma empresa). Custo de NÃO tê-las: fork do
adapter ou monkey-patch da config. Trade-off em favor da compat.

Se decidirmos email verification ou avatar no futuro, as colunas já
existem — basta wiring de aplicação + adicionar NOT NULL onde fizer
sentido (probably não fará — ambas são genuinamente opcionais por
natureza).

Não precisa apertar nada; só está aqui pra que future-Roberto saiba
que essas colunas não são "esquecidas", são intencionais.

### `template_questions.position` — migrar pra `numeric` se reordenar virar dor

Hoje `position` é `integer` sem UNIQUE, com convenção de inserir
espaçado (100, 200, 300, ...) — admite intercalação como 150 sem
renumerar nada. Funciona enquanto a UI consegue achar gaps razoáveis.

Quando ficar apertado (sequência longa, inserções aleatórias frequentes,
ou usuário arrastando reordenamento freneticamente), migrar pra
`numeric` e usar midpoints float: "entre 100 e 200" vira literalmente
150.0, "entre 100 e 150" vira 125.0, e assim por diante. Reordenamento
nunca mais precisa de UPDATE em N linhas.

Custo de adiar: zero hoje (V1 vai criar templates com 5-30 perguntas,
admin reordena uma vez). Custo de adotar quando precisar: 1 migration
ALTER COLUMN TYPE.

### Refatorar `validateForActivation` (~174 linhas) — pós-smoke-E2E

Apontado na auditoria de 2026-06-11: única função acima do teto de
~80 linhas do CLAUDE.md §7 (`src/app/admin/ciclos/actions.ts`). A
complexidade é real (re-parse dos 5 passos do wizard + re-checks de
estado no banco), está bem comentada e coberta pelo fluxo de ativação
— mas dá pra extrair um helper por passo. **Não mexer antes dos smoke
tests E2E**: refatorar o caminho de ativação às vésperas do teste com
gente real troca risco por estética. TODO(roberto, pós-E2E).

### Índices em FKs sem índice — lote quando o volume justificar

Levantado na auditoria de 2026-06-11 (catálogo ao vivo). FKs sem
índice hoje: `users.company_id` (o que mais vai pesar — `listMembers`
filtra por ele sempre), `template_sections.section_id`,
`onboarding_tokens.user_id`, `pending_submissions.evaluatee_id`,
`cycle_report_meta.evaluatee_id`, `cycles.scale_id`,
`company_changes.changed_by`, `users.created_by`, e os do caminho
adormecido de database-sessions (`sessions.user_id`,
`accounts.user_id`). No volume V1 (uma empresa, dezenas de users)
nenhum morde; criar uma migration única com os 5 primeiros quando a
Jobin escalar. Absorve a entry antiga de `users.company_id` do
CRUD de colaboradores.

### Testes de auth ainda não escritos (events/hash)

O test runner existe (vitest, job `test` no CI) e cobre o núcleo de
anonimato/relatório (grouping, finalização, shuffle, agregação, nota
final, percepção). Faltam os testes de auth planejados na entry
original (movida pra Resolvidos):

- `src/lib/auth/events.test.ts`: `redactEmail` malformados; campos
  extras droppados do JSON emitido (spy em console.log);
  `login_failure` → `level: "warn"`.
- `src/lib/auth/hash.ts`: round-trip hash/verify, plaintext vazio,
  72-byte boundary.

Sem urgência — entram na varredura de qualidade da Sprint 4.

### Plano B para Credentials + `session: { strategy: "database" }` — APLICADO (13/05/2026)

Smoke test do `/login` no passo 7 da Sprint 0 confirmou: NextAuth v5
beta 31 ainda lança `UnsupportedStrategy` pra Credentials + database
sessions. Plano B aplicado no commit que introduz o `/login` page.

Mudanças aplicadas:
1. `src/auth.ts`: `session: { strategy: "jwt", maxAge: 60 * 60 }`.
2. `src/auth.ts`: `callbacks.jwt` enriquece token com `role`,
   `companyId`, `isActive` na primeira chamada (post-`authorize`).
3. `src/auth.ts`: `callbacks.session` projeta token → `session.user`
   pra que `getCompanyContext()` leia do shape estável.
4. `src/auth.ts`: `authorize()` retorna o user completo
   (`id`, `email`, `role`, `companyId`, `isActive`), não mais o
   `{ id, email }` mínimo — JWT mode precisa de tudo no primeiro
   shot porque não há adapter hydration depois.
5. `src/lib/auth/context.ts`: augmentations adicionadas pra `User`
   (na minha decisão anterior, eu não tinha augmentado — JWT força
   a mão porque `authorize` retorna esse shape agora) e pra `JWT`.
6. `src/auth.ts`: comentário no adapter override marca a função
   como standby (`find_session_user` da M0009 fica viva mas não é
   chamada — espera o flip de volta pra `database`).
7. CLAUDE.md §3, docs/ANONYMITY.md §3.8.1, este TODO atualizados.

Trade-off honesto: revogação não é instantânea. Atualização de
09/12/2026: o `maxAge` de 1h acima era só limite de inatividade (o
Auth.js renova o cookie a cada página), então um user desativado que
continuasse navegando não saía nunca. Desde então
`src/lib/auth/session-policy.ts` impõe 12h contadas do login e
reconfere a conta no banco a cada 5 minutos (ativa, mesmo papel e
empresa, mesma senha); `maxAge` passou a ser as mesmas 12h. Ver entrada
seguinte ("Migrar pra database session...") sobre quando reverter.

### Migrar pra database session quando Auth.js v5 stable sair

A infraestrutura pra database sessions já está pronta — só não está
ativa enquanto o Plano B acima durar. Quando o v5 stable resolver a
restrição de `UnsupportedStrategy` (ou se decidirmos investir no
workaround de JWT-com-sessão-fake-em-DB, que rejeitamos por ora):

1. `src/auth.ts`: trocar `session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS }`
   por `session: { strategy: "database" }`.
2. `src/auth.ts`: remover (ou manter inertes) os callbacks `jwt` e
   `session` — em `database` mode o adapter override hidrata via
   `find_session_user` e o callback `session` recebe o `user`
   correto direto do adapter. Não precisa de cópia token→session.
3. `src/auth.ts`: opcional — `authorize()` pode voltar a retornar
   só `{ id, email }`; o adapter re-le os campos extras.
4. `src/lib/auth/context.ts`: o augmentation de JWT vira inútil
   mas inofensivo; pode remover ou manter como infra dormente.
5. CLAUDE.md §3 e ANONYMITY.md §3.8.1: reverter notas de standby.

Ganhos da migração: revogação instantânea via `DELETE FROM sessions
WHERE user_id = ...`, e `getSessionAndUser` via M0009 que já é
auditada e testada (`db:check` 4z/4aa). A `find_session_user` é
basicamente "se sente em casa esperando o convite".

Não é prioridade — JWT funciona pro V1. Quando o stable sair, vale
ver se o resolve veio com mudanças de API; caso sim, atualizar o
plano aqui.

### Adapter Auth.js + RLS em `users` — endereçado em M0009

O `DrizzleAdapter` chama `getSessionAndUser(token)` a cada request
autenticado via `dbPublic` (sem tenant context). RLS forçado em
`users` (M0004) bloqueia essas reads. Sem mitigação, o NextAuth não
consegue hidratar sessão pós-login e middleware/layouts protegidos
quebram silenciosamente.

Solução adotada na M0009 (commit imediatamente após este): segunda
função `SECURITY DEFINER`, `find_session_user(p_session_token)`,
análoga a `find_user_for_login`. Adapter customizado em `src/auth.ts`
delega ao `DrizzleAdapter` padrão mas sobrescreve `getSessionAndUser`
pra usar a nova função.

Demais métodos do adapter (`getUserByEmail`, `getUserByAccount`,
etc.) não são exercitados em V1 — sem OAuth, sem email verification.
Se algum fluxo inesperado os invocar, decidir caso a caso: nova
função `SECURITY DEFINER` exige discussão arquitetural antes do
commit, ou pode ser que o adapter nunca chame essas funções em
fluxos que a gente usa.

Entrada permanece aqui pós-resolução como registro da decisão
arquitetural. Estado atual: **três** funções `SECURITY DEFINER` —
`find_user_for_login` (M0007), `find_session_user` (M0009) e
`consume_onboarding_token` (M0010). A terceira foi adicionada com a
discussão arquitetural exigida (pré-auth, app não sabe a empresa até
resolver o token — bypass estruturalmente necessário; ANONYMITY.md
§3.8.1). Uma **quarta** aparecer exige discussão arquitetural
explícita antes do commit (CLAUDE.md §7, atualizada no commit da
M0010).

### Proxy roda em Node runtime — constraint do import chain

`src/proxy.ts` (renomeado de `middleware.ts` no Next.js 16) roda em
Node.js por padrão. O Next 16 não aceita `runtime` config em
arquivos `proxy.ts` — Node é o único runtime aceito automaticamente,
então o `export const runtime = "nodejs"` que existia em Next 15
foi removido no commit do passo 5 da Sprint 0.

A constraint subjacente persiste: o `auth()` no proxy precisa
importar `@/auth`, que importa `@/db`, que faz `import ws from "ws"`
pra polyfillar o WebSocket do Neon serverless Pool — `ws` é
Node-only e não bunda em Edge. Mesmo que o Next 16 aceitasse Edge
runtime em proxies, este projeto não poderia usar sem antes
restruturar o import chain.

Trade-off aceito: cold start mais pesado e perda de geo-distribuição
do proxy. Pra um SaaS B2B com tráfego previsível como o Sonar, isso
é irrelevante; pra um produto público de alto volume seria caro.

Quando revisitar: se migrarmos pra JWT session strategy (entrada
"Plano B" aplicada em 13/05/2026), o adapter call do `auth()`
desaparece — mas o IMPORT chain via `@/db` continua eager, então
mesmo em JWT o `ws` ainda é puxado. Pra desbloquear Edge, precisa
de uma de duas mudanças: (a) lazy-load do `@/db` no `@/auth` (split
em path proxy vs path data); (b) usar o driver HTTP do Neon em vez
do Pool WebSocket nas rotas que o proxy toca.

Não é dívida prioritária — funciona como está. Anota só pra não
esquecer que a escolha de runtime é consequência do shape do import
chain, não preferência independente.

---

## Como usar este arquivo

Quando aparecer algo que valeria fazer mas não é prioridade nem bloqueio
(dívida técnica, refactor adiado, melhoria de UX adiada, etc.), adicione
aqui com contexto suficiente pra retomada futura.

Quando um item for resolvido, remova-o ou mova-o pra uma seção
"Resolvidos" no fim do arquivo com a data e o commit que resolveu.

---

## Resolvidos

### Limpeza de 14/12/2026 — entradas que já estavam feitas

Estavam listadas como abertas e já tinham sido entregues:

- **Threading de `user.name` pelo caminho de auth** (planejado como M0013):
  feito na M0018. `find_user_for_login` devolve o nome, `src/auth.ts` o leva
  ao token e à sessão, e a top bar mostra o nome.
- **Login via função `SECURITY DEFINER`**: `find_user_for_login`, M0007.
- **Toggle de tema persistente**: cookie `sonar_theme` (`src/lib/theme/`),
  lido no servidor.
- **`AUTH_SECRET` na Vercel** (era a única "pendência de deploy"): o deploy
  de produção existe desde junho/2026. A regra de gerar um valor próprio
  para produção, sem reutilizar o de desenvolvimento, continua no
  `.env.example`.
- **`gh` CLI ausente na máquina de dev**: instalado e autenticado. O
  repositório é público desde 12/06/2026.

### Logging externo de auditoria (Bloco H) — resolvido (11/06/2026)

Logger central `src/lib/logger.ts` enviando pro Better Stack
(workspace separado; vars `BETTER_STACK_*` documentadas no
`.env.example`; fail-open sem token). Eventos tipados sem escotilha de
payload livre: auth (o `emit` do `events.ts` agora roteia pelo logger,
callsites intactos — fechou também a entry "Logging atual vai pra
conta principal"), `buffer_write` por submit (contagens, pós-commit),
`buffer_drain`, `cron.daily_run`, `cycle_closed_manually` e
`report_export`. Pipeline verificado vivo em 11/06 (login + export
apareceram no Live tail). ANONYMITY.md §3.7/§3.11 reescritos pro que
existe de fato, incluindo o limite do SQL ad-hoc (trilha de banco é
roadmap — entry própria no topo deste arquivo).

### Limpeza pós-merge da Sprint 4 (10/06/2026)

Entries antigas fechadas de uma vez com os merges dos PRs #46–#49:

- **Wirar cycle_run_daily ao Vercel cron** — `/api/cron/daily` existe
  (CRON_SECRET + SYSTEM_CONTEXT + shuffle de fechamento na mesma
  transação), `vercel.json` agenda `0 3 * * *`.
- **UI member: submissão single-session** — `/avaliar/[assignmentId]`
  + `submitResponses` (estado client-side, beforeunload guard, submit
  atômico com FOR UPDATE).
- **UI member: dashboard "Meu relatório"** — dashboard com pendentes/
  concluídas + relatório completo em `/relatorio/[cycleId]` (cards de
  destaque, radar, buckets, filtro).
- **UI admin: CRUD pool** — sections, questions, modelos, escalas,
  evaluator-role-categories.
- **UI admin: criar ciclo (wizard)** — 6 telas + ativação +
  `/admin/ciclos` lista/detalhe/encerrar.
- **response_final_comments** — DESCARTADO, não implementado: o
  modelo C1 (PRODUCT.md §3.5) substituiu comentário final por
  comentário por pergunta. A tabela não existe e não deve existir;
  reabrir só como feature nova com discussão de produto.
- **Gate B: /onboarding allowlist no proxy** — feito junto com a
  tela `/onboarding` (matcher exclui a rota; comment no proxy.ts
  explica a razão pré-auth).
- **Rate-limit no `/onboarding` por IP** — `consumeOnboardingAction`
  com @upstash/ratelimit (fail-open; `src/lib/security/rate-limit.ts`).
- **`MAX_PASSWORD_BYTES` no loginAction** — enforçado antes do
  `verify()`, resposta genérica preservada. Login também ganhou
  rate limit (20/min IP + 5/min IP+e-mail).

### Configurar vitest + CI test job — resolvido (10/06/2026)

Vitest 4.x configurado (`vitest.config.ts`, script `test`), job `test`
no CI ao lado de lint/typecheck/build. Cobertura atual: núcleo de
anonimato e relatório (`grouping`, `grouping-finalization`, `shuffle`,
`aggregate`, `final-score`, `perception-gap`). Os testes de auth
(events/hash) da entry original seguem pendentes — entry própria em
"Dívidas técnicas".

### Documentação pendente (§X.5 self-assessment + §3.12 bypass) — resolvido (10/06/2026)

PRODUCT.md atualizado: wizard de 6 telas, `has_self_assessment` como
toggle de ciclo (Tela 1), simulação de agrupamento ≥3 na Tela 5,
ativação sem papel congelado. ANONYMITY.md §3.12 documenta a exceção
super_admin do `reject_snapshot_mutation`; §3.3/§3.11 corrigem o tempo
de vida do buffer (até o fechamento, não ~24h); §3.10 documenta a
escrita de `cycle_report_meta`. CLAUDE.md §2.1 sincronizado (sem
`effective_role_for_report`, sem `response_final_comments`).

### Separação de roles (sonar_app) — resolvido em M0003 (12/05/2026)

`DATABASE_URL` da aplicação agora conecta como `sonar_app`, role
criado no SQL Editor do Neon (NÃO pela UI, pra evitar herança de
`neon_superuser` que traz `BYPASSRLS`). Verificado em `pg_roles`:
`rolbypassrls = false`. `neondb_owner` permanece como role de
migrations e ferramentas administrativas via `DATABASE_URL_UNPOOLED`.
Privilégios concedidos via Migration 0003; `PUBLIC` revogado no
schema `public`. Commit: `fix(db): introduce sonar_app role for
runtime RLS enforcement`.

Resíduo: GRANT col-level pra esconder `password_hash` continua na
seção "Dívidas técnicas" acima.

### Armadilha: senha com `/` e `=` quebra parse de DSN — resolvido em 12/05/2026

Senha gerada pro `sonar_app` continha `/` e `=` (caracteres comuns em
base64), o que quebrou o parse de URL no `@neondatabase/serverless` e
vazou no stderr durante debug do `npm run db:check`. Senha rotacionada
pra alfanumérica pura; `.env.example` ganhou aviso explícito sobre o
requisito (`A-Za-z0-9`, `openssl rand -hex 32` ou gerador alfanumérico).

Lição: senhas em connection strings têm requisitos diferentes de
senhas em formulário. Mesmo que ferramentas padrão (password managers,
gerador do SO) produzam base64 por default, conexões via URL exigem
URL-safe — caracteres como `/`, `=`, `+` precisam ser URL-encoded ou
evitados. Detectar isso depois de a senha vazar no stderr é dor; o
aviso no template fecha a porta pro próximo desenvolvedor.

Registrado porque projeto auditável documenta tropeços de configuração
junto com sucessos. Evidência de que o setup é exercitado de verdade,
não só desenhado.
