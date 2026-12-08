# PLANO-DIRETORIA.md

> Documento de trabalho: as mudanças pedidas pela diretoria em 07/12/2026, depois do primeiro ciclo real.
>
> **Como usar:** cada PR sai deste arquivo quando é mergeado. As decisões permanentes migram, no próprio PR, para `PRODUCT.md` / `ANONYMITY.md` / `CLAUDE.md` (esses documentos descrevem só o que já existe no produto). Quando a fila esvaziar, este arquivo é removido.

---

## 1. Marco: ciclo de teste da Jobin — quarta-feira, 09/12/2026

O próximo ciclo da Jobin é um **teste das funcionalidades novas**. A ordem da fila segue o momento em que cada peça é exigida pelo teste:

| Momento | O que precisa estar em produção |
|---|---|
| **Antes de ativar o ciclo** (quarta) | Tudo o que é congelado ou criado na ativação: interpretação das perguntas (snapshot), cargo congelado, data de liberação, responsável pelo feedback e a categoria da avaliação identificada dele, e-mail de convite com a comunicação pré-ciclo. |
| **Durante a janela de resposta** | Tela de resposta: período no cabeçalho, aviso de autoavaliação identificada, interpretação da pergunta, filtro de comentários, envio que nunca perde respostas. |
| **Antes do fim da janela** | Cron fechando o ciclo sozinho; leitura dos relatórios pelo responsável. |
| **Antes da data de liberação** (fim da janela + 14 dias, por padrão) | Relatório orientado a desenvolvimento; comentário da autoavaliação no relatório. |

**Forma de teste (decisão 07/12):** todos os PRs são publicados e testados juntos, numa única rodada com a diretoria, em vez de um teste por PR. Os critérios de aceite de todas as mudanças são consolidados no fim (§6).

**Plano de contingência:** se a avaliação identificada do responsável (PR 13) não estiver pronta na quarta, o teste roda no estado do PR 12: o responsável é designado e lê o relatório, mas **não avalia** a pessoa. É um estado seguro para o anonimato (ver PR 12).

---

## 2. Fila de PRs

| # | PR | Migration | Necessário até |
|---|---|---|---|
| 5 | fix(cron): diagnóstico, correção e estado "janela encerrada" no admin | — | fim da janela |
| 6 | fix(avaliar): o envio nunca perde respostas | — | quarta |
| 7 | Item 4 — período avaliado no cabeçalho | — | quarta |
| 8 | Item 6 — autoavaliação identificada + comentário de self no relatório | M0038 | quarta |
| 9 | Item 2 — interpretação da pergunta | M0039 | quarta |
| 10 | Itens 3 + 7 — cargo e líder direto no cadastro/importação; cargo nos cabeçalhos | M0040 | quarta |
| 11 | Item 1a — data de liberação + hiato | M0041 | quarta |
| 12 | Item 1b — responsável pelo feedback: designação + área de devolutivas | M0042 | quarta (designação); fim da janela (leitura) |
| 13 | Item 1c — avaliação identificada do responsável | M0043 | quarta |
| 14 | Item 7 — sugestões do organograma no wizard | — | quarta |
| 15 | Item 5 — filtro de comentários | — | quarta |
| 16 | Item 8b — comunicação pré-ciclo | — | quarta |
| 17 | Reset de senha por e-mail | M0044 | quarta (ideal) |
| 18 | Item 8a — relatório orientado a desenvolvimento | — | data de liberação |

Os números das migrations seguem a ordem acima e mudam se a ordem mudar. Toda migration é **aditiva** (colunas e tabelas novas, nenhum drop ou rename), então é aplicada **antes** do merge do PR dela — o código antigo continua funcionando com o banco novo.

---

## 3. Escopo de cada PR

### PR 5 — fix(cron)
- **Causa encontrada e corrigida por configuração em 08/12:** o cron nunca tinha rodado com sucesso porque o `CRON_SECRET` estava ausente ou divergente no ambiente Production da Vercel. A rota respondia 401 sem registrar nada. Depois de recriar a variável e fazer o redeploy, o "Run" fechou o ciclo demo da Serraggio e enviou os resultados.
- Os erros `Failed to find Server Action "x"` vistos nos logs **não são do cron**: têm a assinatura de sondas automáticas de scanners (POST com cabeçalho `Next-Action: x`, procurando servidores vulneráveis à CVE-2025-55182). A versão em uso já tem a correção.
- **O que o PR ainda entrega:** a rota deixa de falhar em silêncio. O 401 passa a registrar o motivo (secret não configurado, cabeçalho ausente ou diferente; nunca o valor) e o 500 registra o tipo do erro e a etapa, sem dados, com um evento de auditoria de falha.
- O admin passa a ver o estado "janela encerrada — aguardando encerramento", com o botão "Encerrar" em destaque, para o caso de o cron falhar de novo.
- **Por que é pré-requisito do item 1:** a garantia de que o relatório "não fica retido indefinidamente" depende de o ciclo fechar sozinho no fim da janela.

### PR 6 — fix(avaliar): o envio nunca perde respostas
Critério de aceite (decisão 07/12): **se o botão de enviar pôde ser clicado e a memória local foi descartada, a avaliação está gravada.** Nada apaga as respostas da tela, a não ser fechar o navegador sem enviar.
- **Hoje isso é violado.** Se a sessão expirou (o JWT dura 1h e não renova enquanto a pessoa responde) ou a rede caiu, a action lança erro, a página de erro substitui o formulário e todas as respostas somem sem gravar.
- **Correção:**
  - A action nunca lança; devolve um resultado tipado, inclusive "sessão expirada".
  - O cliente trata qualquer falha sem desmontar o formulário.
  - A mensagem orienta: "entre de novo em outra aba e clique Enviar outra vez".
- **Única exceção:** a avaliação já foi enviada em outra aba. Ela está gravada, e a regra de anonimato impede gravar duas vezes.

### PR 7 — Item 4: período avaliado
O período aparece como mais uma informação do cabeçalho, sem elemento novo, na tela de avaliação, no relatório e no PDF.

### PR 8 — Item 6: autoavaliação identificada
- **Bug:** o comentário de self é gravado em `responses`, mas `aggregateReport` o descarta.
- **Correção:** ele passa a aparecer no relatório e no PDF.
- **Tela de autoavaliação:**
  - O aviso de anonimato (que é falso para self) é substituído por um aviso explícito: notas e comentários da autoavaliação são identificados e aparecem no relatório, lido pelo avaliado, pelo responsável pelo feedback e pela administração.
  - O prompt de normalização deixa de aparecer na autoavaliação.
- **Retroatividade:** coluna `cycles.self_assessment_disclosed`, `false` nos ciclos existentes e `true` nos novos. Nos ciclos antigos, o comentário de self aparece **só para o próprio avaliado**: as pessoas escreveram sob o aviso de anonimato.

### PR 9 — Item 2: interpretação da pergunta
- **Banco:** `questions.description` (opcional, até **1000** caracteres) e `cycle_snapshot_questions.description`; `create_cycle_snapshot` recriada para copiar o campo.
- **Telas:**
  - Admin: campo "Como interpretar esta pergunta".
  - Avaliação: texto recolhível abaixo da pergunta.
  - Relatório: exibido também.
- Vale só para ciclos ativados depois do merge (o snapshot é imutável).

### PR 10 — Itens 3 + 7: cadastro
- **Banco:**
  - `users.job_title` (opcional, até 100 caracteres).
  - `users.direct_leader_id` (opcional). Uma CHECK impede a pessoa de ser líder de si mesma e um trigger garante líder e liderado na mesma empresa.
- **Telas e importação:** criar/editar colaborador; Excel de importação com as colunas opcionais "Cargo" e "E-mail do líder direto" (importação em duas passadas).
- **Cargo congelado na ativação**, na tabela nova `cycle_evaluatees` (uma linha por avaliado por ciclo; RLS ENABLE + FORCE). O ciclo novo usa o cargo atual; um ciclo antigo mantém o cargo da época.
  - Cabeçalho da avaliação: "Avaliando: Nome · Cargo".
  - Também aparece no relatório e no PDF.
  - A Tela 6 avisa quando há avaliados sem cargo.
- **Onboarding pendente não impede participação**, como avaliado ou avaliador (confirmado no código em 07/12).

### PR 11 — Item 1a: data de liberação
- **Banco:** `cycles.report_release_at`, definida na Tela 1. Padrão: fim da janela + 14 dias; mínimo: 1 dia depois do fim da janela.
  - Ciclos antigos ficam `NULL`, que significa "libera no encerramento" (comportamento de hoje).
- **A liberação é checada na leitura, não feita pelo cron:** acontece no horário mesmo se o cron falhar. A RLS de leitura do avaliado também passa a checar a data.
- **O avaliado sabe quando o relatório libera:**
  - status "disponível em DD/MM" no dashboard;
  - aviso na página do relatório;
  - e-mail no encerramento com a data.
- **O admin não vê o próprio relatório antes da liberação** (página, PDF, planilha e RLS). Ele também tem um responsável pelo feedback.
- O e-mail de resultados ao avaliado sai na data de liberação.

### PR 12 — Item 1b: responsável pelo feedback
- **Designação:** obrigatória, uma pessoa por avaliado, na Tela 5. Padrão: o líder direto. Gravada em `cycle_evaluatees.feedback_owner_id`.
- **Leitura:**
  - O responsável recebe os relatórios no encerramento, com e-mail.
  - Área "Devolutivas" no dashboard do member e na home do admin, com rota própria `/devolutivas/[cycleId]/[evaluateeId]` e PDF.
  - RLS nova permite que ele leia o relatório dos avaliados pelos quais responde.
  - Downloads registrados na trilha de auditoria.
- **Neste estado o responsável não pode avaliar quem ele vai devolver** (bloqueado pelo wizard e pelo banco). Motivo: quem lê um relatório que contém as próprias respostas anônimas consegue subtraí-las e expor as dos outros.

### PR 13 — Item 1c: avaliação identificada do responsável (opção A, decidida em 07/12)
- **Categoria:** nova categoria de sistema "Responsável pelo feedback", uma exceção estrutural igual ao `self`: grupo próprio, nunca agrupada com outras, exibida com o nome.
- **Quem lê:** a avaliação dele é **identificada** para todos os leitores do relatório, e ele é avisado na tela de resposta.
- **Nota final:** a nota do responsável **entra na nota final**.
- **Quórum:** o quórum de anonimato (≥2) **conta só avaliadores anônimos**. Isso é obrigatório: com "responsável + 1 anônimo", a única resposta anônima ficaria exposta.
- **Wizard:** cada avaliado precisa de responsável + pelo menos 2 avaliadores anônimos.
- **Código e docs afetados:** `grouping.ts`, `response-planning.ts`, `shuffle.ts` (quórum e meta), `aggregate.ts` (série própria), preview do wizard, testes de anonimato e `ANONYMITY.md` §2/§3.5.

### PR 14 — Item 7: sugestões do organograma no wizard
- **Pré-preenchimento da Tela 5:**
  - os liderados diretos ativos entram como "Liderados";
  - o líder direto é sugerido como responsável pelo feedback.
- **Avisos que não bloqueiam:**
  - um liderado foi removido da avaliação do líder;
  - "Liderados" não foi marcada na Tela 3.

### PR 15 — Item 5: filtro de comentários
- **Função pura, com testes, igual no cliente e no servidor:** se passa no cliente, passa no servidor.
- **Restritivo e ao vivo:** alerta no campo e envio bloqueado enquanto houver comentário reprovado.
- **Checks:**
  - mínimo de caracteres em todo comentário preenchido;
  - tecla repetida e padrão repetido;
  - diversidade de caracteres;
  - compressibilidade (complexidade Lempel-Ziv em TypeScript puro);
  - repetição entre perguntas e seções;
  - texto aleatório de teclado, com exceção para siglas.
- **O conteúdo rejeitado não é registrado em lugar nenhum:** nem log, nem auditoria, nem banco.
- **Âncoras de qualidade:** guia "comportamento observável → impacto → sugestão", conciliado com a orientação de anonimato (comportamento geral, sem episódio datado). O trade-off com estilo de escrita é registrado no `COMMENTS_RISK.md`.

### PR 16 — Item 8b: comunicação pré-ciclo
- O convite ganha propósito (a descrição do ciclo, renomeada para "Propósito" no wizard), período avaliado, escopo e dicas de comentário. Continua sem nomear avaliados.
- A tela de avaliação ganha o bloco "Sobre este ciclo".

### PR 17 — Reset de senha (R1, decidido em 07/12)
- **Fluxo:**
  - "Esqueci minha senha" no login. A resposta é sempre a mesma, exista a conta ou não.
  - O e-mail é enviado depois da resposta ao navegador, para o tempo não revelar se a conta existe.
- **Token:**
  - 32 bytes, só o hash no banco;
  - uso único, validade de 1h;
  - um pedido novo invalida o anterior.
  - Abrir o link só valida; consumir, só ao enviar a nova senha (scanners de e-mail não queimam o link).
- **Proteções e avisos:**
  - limite de tentativas por IP e por e-mail;
  - e-mail de aviso "sua senha foi alterada";
  - sem login automático depois do reset.
- **Infraestrutura:** reaproveita a do onboarding. `onboarding_tokens` ganha `purpose` (onboarding / password_reset) e as 3 funções existentes passam a receber o propósito. **Nenhuma `SECURITY DEFINER` nova** (continuam 5); a justificativa vai para o `ANONYMITY.md` §3.8.1.
- Quem ainda não fez onboarding recebe um link de onboarding novo.
- O `super_admin` fica fora do reset pelo portal (só via SQL).
- **Limite honesto:** sessões já abertas não caem na hora (JWT de 1h).

### PR 18 — Item 8a: relatório orientado a desenvolvimento
- **Nova ordem:**
  1. "Como ler este relatório", **aberto por padrão a cada visita** e fechável com um clique;
  2. destaques: 3 pontos fortes, 3 maiores oportunidades e 3 maiores gaps entre autopercepção e grupo;
  3. composição e detalhamento por seção;
  4. nota final e autoavaliação, menores, no fim.
- O PDF espelha a mesma ordem.

---

## 4. Decisões registradas em 07/12/2026

- **Item 1:** opção A (avaliação identificada do responsável). A nota dele entra na nota final; o quórum de anonimato conta só anônimos; hiato padrão de 14 dias, mínimo de 1; o avaliado vê a data de liberação; o admin não vê o próprio relatório antes da liberação.
- **Item 2:** limite de 1000 caracteres.
- **Item 3:** cargo congelado na ativação.
- **Item 4:** período só como texto no cabeçalho.
- **Item 5:** filtro restritivo e ao vivo, com o critério de aceite do PR 6.
- **Item 6:** aprovado, incluindo a retroatividade (comentários antigos de self só para o avaliado).
- **Item 7:** quem ainda não fez onboarding pode participar.
- **Item 8:** "como ler" sempre aberto ao abrir o relatório.
- **Reset de senha:** opção R1; `super_admin` só via SQL.
- **Planilha de notas do admin:** continua aberta. Exceção: quando o admin foi um de exatamente 2 avaliadores de uma pessoa, a nota final dela sai em branco para ele (M0037, `ANONYMITY.md` §3.13).
- **Dependências:** atualização de segurança vira o PR 3, antes de qualquer funcionalidade.

---

## 5. Operação

**Migrations — branch `dev` no Neon.**
1. O branch `dev` (criado a partir de produção) recebe cada migration primeiro.
2. Ali rodam `npm run db:check`, `npm test`, `npm run build` e o smoke test.
3. Só então a migration vai para produção, seguida do merge do PR.

Antes de aplicar em produção, crie um ponto de restauração (branch do Neon a partir de produção). Claude nunca lê nem edita arquivos `.env*`.

Como apontar para o `dev` sem mexer no `.env.local`:
1. Crie o arquivo `.env.dev.local` só com `DATABASE_URL` e `DATABASE_URL_UNPOOLED` do branch `dev` (Connection Details do Neon, mesmos papéis do `.env.local`). Ele fica fora do git pela regra `.env*`.
2. Rode `npm run db:migrate:dev` e depois `npm run db:check:dev`.
3. Os scripts se recusam a rodar se faltar uma das chaves ou se alguma URL apontar para o mesmo endpoint do `.env.local`.
4. Produção continua com `npm run db:migrate` e `npm run db:check`.

**Cron (funcionando desde 08/12):**
- Sinal de execução bem-sucedida: a linha `daily_run` nos logs da Vercel e o evento `cron.daily_run` no Better Stack. Sem essa linha, o cron não rodou.
- Se o `CRON_SECRET` for trocado, a variável precisa estar marcada para **Production** e o deploy de produção precisa ser refeito; sem isso a rota responde 401.
- O botão "Run" da Vercel **executa o job real** (fecha ciclos com janela vencida, drena o buffer, envia lembretes e resultados). Antes de usá-lo, rodar o preview somente leitura (`scripts/smoke-cron-preview.mjs`, local e fora do git), que lista o que o cron faria agora.

---

## 6. Critérios de aceite (consolidados ao final)

Preenchidos à medida que cada PR entra; viram o roteiro da rodada de teste com a diretoria.

- **Base atualizada (dependências, 08/12):** login, definição de senha no onboarding, envio de avaliação, relatório e PDF do avaliado, PDF e planilha do admin e importação de colaboradores por Excel funcionam como antes.
- **Cron:** o ciclo de teste fecha sozinho na primeira execução do cron (03:00 UTC) depois do fim da janela, com `cron.daily_run` no Better Stack.
- **Admin que avaliou alguém (M0037):** na página do ciclo encerrado, a pessoa que ele avaliou aparece com "Você avaliou" no lugar de "Baixar PDF", e o link direto do PDF responde com a mesma explicação. Na planilha, a linha dela vem completa se houve 3 ou mais avaliadores; com exatamente 2, as notas vêm em branco com "Nota oculta: você avaliou esta pessoa". Os demais PDFs e notas continuam disponíveis, e o admin continua lendo o próprio relatório.
- **Envio da avaliação (PR 6 / PR 15):** se o botão de enviar pôde ser clicado e a memória local foi descartada, a avaliação está gravada. Sessão expirada, queda de rede ou comentário reprovado nunca apagam as respostas da tela.
