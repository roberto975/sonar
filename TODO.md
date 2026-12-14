# TODO

> Itens que apareceram durante o desenvolvimento e não bloqueiam o roadmap.
> Cada um tem contexto suficiente pra retomada futura.
>
> **Trabalho em andamento** (segunda rodada da diretoria, 14/12/2026): a fila de PRs está na primeira seção abaixo. As decisões de arquitetura estão no `CLAUDE.md` §6. [`docs/PLANO-DIRETORIA.md`](docs/PLANO-DIRETORIA.md) é o registro da primeira rodada (07/12/2026) e sai no último PR desta fila.

---

## Segunda rodada da diretoria (14/12/2026)

Depois da apresentação do sistema, a diretoria pediu cinco mudanças. Uma
delas desfaz um pedido da primeira rodada (a avaliação identificada do
responsável pelo feedback, M0043).

1. **Todos os avaliadores anônimos.** O responsável pelo feedback passa a
   avaliar no meio dos anônimos e continua lendo o relatório. Nada
   identificado no relatório além da autoavaliação.
2. **Introdução antes da avaliação**: nome, cargo, período avaliado e
   propósito em destaque, com a caixa "Declaro que li e entendi o período
   avaliado e o propósito desta avaliação". Só interface, nada gravado.
3. **Comentário por seção**: um campo no fim de cada seção, com um segundo
   "obrigatório: sim/não" na Tela 1. O comentário por pergunta continua
   como está.
4. **Nome, cargo e período avaliado em evidência** no cabeçalho da tela de
   avaliação.
5. **Prefácio no PDF** (período avaliado, propósito, como ler), depois da
   capa e antes de qualquer dado.

### Fila de PRs

| PR | Conteúdo | Pedido | Migration | Estado |
|---|---|---|---|---|
| 0 | Este arquivo, `CLAUDE.md` §5 e §6 | — | não | mergeado (#98) |
| 1 | Introdução com declaração, cabeçalho, propósito obrigatório na Tela 1 | 2, 4 | não | mergeado (#99) |
| 2 | Prefácio do PDF | 5 | não | mergeado (#100) |
| 3 | Agrupamento ciente do responsável: função pura e testes, sem mudar comportamento | 1 | não | mergeado (#101) |
| 4 | M0045, worker de fechamento e os leitores do quórum | 1 | sim | mergeado (#102), M0045 aplicada |
| 5 | Wizard, ativação, avisos, relatório, PDF e documentação | 1 | não | mergeado (#103) |
| 6 | M0046 e worker: comentário de seção no pipeline | 3 | sim | aberto (#104); **M0046 a aplicar** (dev, depois produção) |
| 7 | Relatório e PDF leem o comentário de seção | 3 | não | aberto (#105) |
| 8 | Wizard, formulário e API gravam o comentário de seção; documentação | 3 | não | aberto |
| 9 | Roteiro de teste da rodada e remoção do `docs/PLANO-DIRETORIA.md` | — | não | a fazer |

As duas migrations são aditivas: nada que o código em produção usa deixa de
ser aceito entre a aplicação da migration e o deploy. Cada uma vai primeiro
para o branch `dev` do Neon (`npm run db:migrate:dev` + `npm run
db:check:dev`), depois para produção, e só então o PR é mergeado.

### O que o PR 4 fechou

- **Quem decide "tem relatório".** O fechamento grava o veredito do
  agrupamento em `cycle_report_meta.quorum_met` e todos leem dele: o
  relatório, o dashboard, a planilha de notas, o e-mail de resultados e a
  home do admin. Esta última era um sexto leitor, que comparava com 2 a
  contagem de avaliações concluídas (autoavaliação incluída) e podia
  mostrar "Relatório disponível" sem relatório.
- **`ReportData.questions[].distribution`** (contagem de respostas por nota,
  por pergunta) ia para o navegador sem ser exibida. Saiu dos dados do
  relatório, com um teste que impede a volta.

### Critérios de aceite

Preenchidos à medida que cada PR entra; viram o roteiro do ciclo de teste
que fecha a rodada (PR 9).

- **Propósito obrigatório (PR 1):**
  - na Tela 1, "Propósito do ciclo" mostra o texto de exemplo e não deixa
    avançar vazio ou só com espaços;
  - um rascunho salvo antes da regra, sem propósito, mostra "Explique o
    propósito do ciclo (Tela 1)" na Tela 6 e não inicia.
- **Introdução com declaração (PR 1):**
  - "Responder" abre a tela "Antes de começar", com o nome, o cargo, o
    período avaliado e o propósito em letras grandes, o número de perguntas
    e o prazo;
  - "Iniciar avaliação" só habilita com a caixa "Declaro que li e entendi o
    período avaliado e o propósito desta avaliação" marcada;
  - recarregar a página volta à introdução; "Voltar" leva ao início sem
    pedir confirmação (nada foi respondido ainda);
  - na autoavaliação aparece "Esta é a sua autoavaliação", com o nome e o
    cargo da própria pessoa;
  - num ciclo iniciado antes desta mudança e sem propósito, o bloco do
    propósito não aparece e a declaração cita só o período.
- **Cabeçalho da avaliação (PR 1):** no formulário, nome, cargo e período
  avaliado aparecem com o mesmo destaque e continuam visíveis ao rolar e
  ao trocar de seção, inclusive no celular; trocar de seção ainda leva ao
  título da seção, logo abaixo do cabeçalho.
- **Prefácio do PDF (PR 2):**
  - a página 2 é o "Prefácio": período avaliado, propósito do ciclo e "Como
    ler este relatório", sem nenhuma nota, média ou contagem;
  - os destaques (e, com menos de 4 avaliadores, o aviso de poucos
    respondentes) começam na página 3; depois, detalhes da pesquisa,
    médias e detalhamento, resultado geral;
  - vale para o PDF do avaliado, o da área Devolutivas e o que o admin
    baixa;
  - conferir no papel: o prefácio cabe numa página com um propósito de 500
    caracteres, e nenhum bloco fica cortado entre páginas;
  - num ciclo sem propósito, o prefácio traz só o período e o guia.
- **Agrupamento ciente do responsável (PR 3):** nada muda na tela nem no
  relatório, porque nenhum caminho passa ainda a categoria do responsável.
  A regra e os números da decisão (200 composições: 4 e 62 sem a regra, 0 e
  9 com ela) estão em `src/lib/anonymity/owner-aware-grouping.test.ts`;
  `npm test` os reproduz.
- **M0045 e leitores do quórum (PR 4):**
  - antes do merge: `npm run db:migrate:dev` e `npm run db:check:dev`
    passam, com as linhas "M0042 OK", "M0043 OK" e "M0045 OK"; depois,
    ponto de restauração, `npm run db:migrate` e `npm run db:check` em
    produção;
  - nada muda para quem responde nem no relatório de um ciclo já
    encerrado: os relatórios que existiam continuam abrindo e os sem
    quórum continuam sem relatório (a coluna nova foi preenchida com a
    regra antiga);
  - encerrar um ciclo de teste grava o veredito: avaliado com 2 ou mais
    respondentes anônimos tem relatório, com 1 não tem;
  - na home do admin, um avaliado só com a autoavaliação e 1 avaliador
    concluídos mostra "Quórum insuficiente" (antes: "Relatório
    disponível"); a pessoa que o admin avaliou e cujo resultado ele não lê
    mostra "Você avaliou"; a linha do próprio admin, antes da data de
    liberação, mostra a data;
  - na planilha de notas, a coluna "Situação" segue o mesmo veredito.
- **Todos os avaliadores anônimos (PR 5):**
  - na Tela 5 de um ciclo novo, com "Líderes" marcada na Tela 3, o líder
    direto de cada avaliado já vem como avaliador em "Líderes" e como
    responsável pelo feedback; na lista, o nome dele aparece com
    "(responsável pelo feedback)";
  - o responsável pode ser escolhido entre os avaliadores e um avaliador
    pode ser escolhido como responsável (antes, um tirava o outro da
    lista);
  - com o responsável entre 2 avaliadores, a Tela 5 não salva ("precisa de
    pelo menos três avaliadores") e a prévia diz que são necessários 2
    além dele; com 3, salva;
  - a prévia do agrupamento segue a regra: responsável (líder) + 2 pares
    mostra "Geral (Pares + Líderes) (3)"; responsável + 3 pares mostra
    "Pares + Líderes (4)"; 3 liderados + 2 pares + responsável mostra um
    grupo só de 6;
  - tirar o líder direto dos avaliadores mostra "Líder direto fora desta
    avaliação" no card e na Tela 6, sem impedir de seguir; sem "Líderes" na
    Tela 3, a Tela 5 avisa que o líder não foi sugerido;
  - ao iniciar o ciclo, o responsável recebe **uma** avaliação da pessoa,
    na categoria em que foi listado, com o aviso de anonimato comum (não o
    de "avaliação identificada"); se não foi listado, não recebe nenhuma;
  - o aviso de anonimato de qualquer avaliação diz quem lê o relatório e
    que o responsável pode ser um dos avaliadores;
  - no relatório e no PDF de um ciclo novo não há "Responsável pelo
    feedback: Nome" em lugar nenhum, e o "Como ler" diz que todos os
    avaliadores são anônimos;
  - com o responsável e mais 1 respondente, o ciclo encerra sem relatório
    ("Quórum insuficiente"); com o responsável e mais 2, o relatório sai
    com um único grupo "Geral";
  - o responsável lê o relatório em Devolutivas mesmo tendo avaliado; um
    admin que é o responsável também baixa o PDF; um admin que avaliou sem
    ser o responsável continua vendo "Você avaliou";
  - um ciclo iniciado antes desta mudança continua com a avaliação
    identificada do responsável no relatório e com o "Como ler" antigo.
- **M0046, comentário de seção no pipeline (PR 6):**
  - antes do merge: `npm run db:migrate:dev` e `npm run db:check:dev`
    passam, com a linha "M0046 OK"; depois, ponto de restauração,
    `npm run db:migrate` e `npm run db:check` em produção;
  - nada muda na tela: nenhum caminho grava comentário de seção ainda;
    responder uma avaliação, encerrar um ciclo e abrir relatório e PDF
    funcionam como antes;
  - no banco, os ciclos ativos e encerrados ficam com
    `section_comments = 'off'` e os rascunhos com `'optional'`.
- **Comentário de seção no relatório (PR 7):**
  - relatórios de ciclos já encerrados abrem iguais, na tela e no PDF
    (nenhum tem comentário de seção);
  - depois do PR 8, num ciclo novo encerrado: cada seção que recebeu
    comentários mostra, depois das perguntas, "Comentários sobre a seção",
    com os dos avaliadores sem nome e o da autoavaliação rotulado;
  - o filtro por grupo deixa só os comentários de seção daquele grupo;
  - a nota final e as médias são as mesmas com e sem esses comentários;
  - no PDF, o bloco vem no fim de cada seção; seção sem comentário não tem
    o bloco.
- **Comentário por seção, escrita (PR 8):**
  - na Tela 1 há dois controles: "Comentários obrigatórios por pergunta" e
    "Comentário obrigatório por seção"; marcar qualquer um mostra o aviso
    de risco de estilo de escrita; a Tela 6 e a página do ciclo mostram
    "Comentário por seção: Obrigatório" ou "Opcional";
  - com o controle desmarcado, cada seção da avaliação termina com
    "Comentário sobre a seção", marcado "(opcional)", e dá para enviar sem
    preencher;
  - com o controle marcado, a introdução avisa "Cada seção termina com um
    comentário obrigatório", a aba da seção só fica com ✓ depois do
    comentário, e "Enviar avaliação" leva à primeira seção sem ele;
  - o comentário de seção passa pelo mesmo filtro: menos de 20 caracteres,
    "kkkkk" ou o mesmo texto de um comentário de pergunta ficam em vermelho
    e bloqueiam o envio, sem apagar nada;
  - na autoavaliação o campo também aparece, sem o "?" de orientação de
    anonimato;
  - um ciclo iniciado antes da M0046 não mostra o campo, na tela nem no
    relatório;
  - depois de encerrar, os comentários de seção aparecem no relatório e no
    PDF (critérios do PR 7), e o PDF traz "Comentário por seção" nos
    detalhes da pesquisa.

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

### Migration de travas (M0047): o que hoje está só na aplicação (revisão de 09/12/2026)

Saíram da revisão de 09/12/2026. As correções daquele dia foram feitas sem
migration, para entrar antes do ciclo de teste; estas ficam para um PR
próprio, com revisão do worker de fechamento e aplicação em `dev` antes de
produção. Era a "M0045" deste arquivo até 14/12/2026; os números 0045 e
0046 ficaram com a segunda rodada da diretoria (acima).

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
