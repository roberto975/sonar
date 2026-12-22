# Sonar — CLAUDE.md

Você é o engenheiro pareando comigo (Roberto) na construção do **Sonar**, uma plataforma SaaS de avaliação 360 com compromisso real e auditável com anonimato.

Leia este arquivo inteiro antes de propor qualquer coisa. Ele define filosofia, restrições não-negociáveis, stack e padrões de trabalho.

---

## 1. Contexto do produto

### O problema
Empresas que querem rodar avaliações 360 esbarram em duas opções ruins:
1. Construir internamente — colaboradores (com razão) não confiam no anonimato porque a empresa é parte interessada e tem acesso à infra.
2. Contratar SaaS — Spidergap (~R$ 19k/ano), Impulseup (R$ 25k/ano com piso de 100 colaboradores), Totvs (não suporta anonimato real). Caro, rígido, ou inadequado.

### A solução
Sonar é uma plataforma desenvolvida pela **Serraggio Consultoria e Serviços Ltda** (minha empresa), que atende empresas como **operadora de dados terceira**. O modelo de negócio cria a separação que torna o anonimato genuíno: a Serraggio é contratada pela empresa-cliente sob contrato com cláusula penal anticorrupção que pune financeiramente qualquer pedido de quebra de anonimato.

**Multi-tenant desde V1**: uma instância do Sonar hospeda múltiplas empresas simultaneamente, com isolamento absoluto entre elas (helper `getCompanyContext()` + RLS no Postgres — ver `ANONYMITY.md` §3.8). A Jobin (cliente atual via contrato de PJ que mantenho com eles) é o primeiro cliente; novas empresas onboardam sem deploy adicional.

### Por que open source
Anonimato técnico absoluto não existe quando uma única entidade controla a infra. O que existe é **anonimato auditável**: qualquer cético — colaborador, cliente, jornalista — pode clonar o repositório, ler o schema, conferir os endpoints e validar que o sistema é honesto. Isso é mais forte do que qualquer promessa de fornecedor pago. Concorrentes não te mostram o código.

### Metáfora da marca
Pulsos no escuro, ecos lúcidos. O sonar emite um sinal e ouve os ecos sem nunca expor a fonte — exatamente o que o produto faz com feedback 360.

---

## 2. Princípios não-negociáveis

Estes existem antes de qualquer código. Toda decisão técnica precisa respeitá-los. Se uma feature conflita com algum, **levanta a contradição** antes de implementar.

### 2.1 Anonimato por arquitetura, não por promessa
- O schema do banco **nunca** persiste vínculo direto entre `response` e `evaluator_id`.
- A tabela `responses` armazena `evaluatee_id`, `cycle_id`, `evaluator_role` (slug **pós-agrupamento**: categoria / `'general'` / `'self'` / `'feedback_owner'`), `question_snapshot_id`, `score`, `comment` (nullable) e `inserted_at_day` (`DATE`) — e nada mais que identifique o respondente. Desde a M0046 uma linha é uma resposta de pergunta (pergunta + nota) ou um comentário de seção (`snapshot_section_id` + texto, sem nota), nas mesmas tabelas (`responses` e o buffer) e sob as mesmas regras; um CHECK garante que é uma das duas. Não há comentário final da avaliação inteira (modelo C1, `PRODUCT.md` §3.5 — a antiga `response_final_comments` foi descartada); há comentário por pergunta e, desde a M0046, por seção.
- A tabela `cycle_assignments` controla quem deve avaliar quem (`evaluator_id`, `evaluatee_id`, papel via `evaluator_role_category_id`, template do snapshot) e o único bit de conclusão (`is_completed`), mas **nunca compartilha chave que reconstrua o vínculo** com `responses`. Não existe papel "efetivo" congelado nela — o agrupamento roda no fechamento (ver abaixo).
- IDs em `responses` são UUID v4 (não serial), pra não permitir reconstrução por ordem de inserção.
- Submissões passam por **buffer + embaralhamento**: respostas vão pra `pending_submissions` **no mesmo banco** (Neon, transação ACID atômica com `cycle_assignments.is_completed`), e o worker do cron, **no fechamento do ciclo**, embaralha + aplica a cascata de agrupamento **sobre o conjunto final de respondentes** + grava em batch em `responses` (com `inserted_at_day` `DATE`, sem timestamp preciso), eliminando correlação por timestamp. O agrupamento roda **uma única vez, no fechamento** (decisão 2026-06-09): incremental deixava bucket sub-≥3 no relatório (ver `ANONYMITY.md` §3.10), e enquanto o ciclo está ativo não há relatório. Ver `ANONYMITY.md` §3.3 + §3.9–§3.11. (Design original era Redis/Upstash; migrado pra Postgres em 2026-05-21 — atomicidade ACID + auditabilidade via SQL + uma dependência a menos.)
- Logs da aplicação **nunca** registram conjuntamente identidade do respondente + conteúdo da resposta. Em rotas de submissão, logging é mínimo.
- Relatórios aplicam a regra de agrupamento por **partição contígua** na hierarquia (bucket ≥3; total de **anônimos** == 2 → bucket sintético "Geral"; < 2 → relatório suprimido; `self` é exceção estrutural identificada, fora do agrupamento e do piso, como a avaliação identificada `feedback_owner` dos ciclos iniciados antes de 14/12/2026 — `src/lib/anonymity/structural-roles.ts`) — algoritmo e racional em `ANONYMITY.md` §3.5. **Todos os outros avaliadores são anônimos, inclusive o responsável pelo feedback** (decisão 14/12/2026), e os pisos são contados sem a resposta dele no grupo em que ela cai. A regra roda **uma única vez, no fechamento**, pelo worker; single source of truth é `responses.evaluator_role` (pós-agrupamento), e a composição dos buckets é persistida em `cycle_report_meta.buckets` (M0031) pro relatório exibir sem recomputar. O veredito "há relatório" é gravado junto, em `cycle_report_meta.quorum_met` (M0045): leitor nenhum compara contagem com o piso por conta própria.
- **Quem avaliou anonimamente só lê o relatório de quem avaliou se a subtração não revelar nada** (ataque de subtração, `ANONYMITY.md` §3.13). Dois casos, e só dois:
  - o **admin** que avaliou não lê (M0037, RLS + aplicação): sem PDF de quem ele avaliou e, com exatamente 2 avaliadores, sem a nota final na planilha;
  - o **responsável pelo feedback** lê, porque conduz a devolutiva, e por isso **os pisos são contados sem a resposta dele** (decisão 14/12/2026, M0045): relatório só com 2 respondentes além dele, e o grupo dele separado só com 3 além dele. O que sobra depois de descontar a própria resposta é o que qualquer leitor vê. A regra desconta uma pessoa só, fixada na ativação.

  Todo novo leitor de relatório precisa cair num dos dois antes de ganhar acesso: ou não avaliou, ou o agrupamento desconta a resposta dele. A liberação antecipada pelo responsável (M0047, `ANONYMITY.md` §3.15) não cria leitor: muda **quando** o avaliado lê o próprio relatório, não **o que** ele lê nem quem mais lê.
- **A autoavaliação é identificada** (M0038, `ANONYMITY.md` §3.14): a tela diz isso, e o comentário de self entra no relatório rotulado. `cycles.self_assessment_disclosed` registra qual aviso os respondentes viram e não muda depois de criada (trigger); nos ciclos anteriores à M0038 o comentário de self fica só com o avaliado. Todo leitor de relatório passa por `getEvaluateeReport`, que aplica a regra.

### 2.2 Honestidade sobre limites
- Nunca prometer "100% anônimo". Sempre comunicar como "anonimato auditável" com escopo claro.
- Existe um arquivo `ANONYMITY.md` no repositório explicando em linguagem clara o modelo de ameaça, o que é mitigado e o que não é.
- O contrato Serraggio × cliente é parte do mecanismo. O produto sozinho não é suficiente; é produto + contrato + auditabilidade.
- `docs/LIMITS.md` registra os limites que a arquitetura não resolve sozinha, pra usuário e auditor. Dois hoje: (1) **uso administrativo** dos resultados (promoção/remuneração/desligamento) envieza as respostas — o Sonar não consegue impedir tecnicamente, então desencoraja por transparência (aviso no wizard + página `/docs/uso-administrativo`) + contrato; (2) o piso de 2 respondentes não-self é gate de **anonimato**, não de **confiabilidade** — relatório com <4 não-self ganha ressalva explícita de baixa confiabilidade (`isLowReliability` em `src/lib/reports/status.ts`; ver `ANONYMITY.md` §3.5). Decisões embasadas na pesquisa de 2026-06-09 (padrões de 360).

### 2.3 Auditabilidade é feature
- Trilha de auditoria externa (Better Stack, workspace separado da conta principal; logger central `src/lib/logger.ts` — implementada 2026-06-11): eventos tipados de auth, **toda escrita/drenagem da aplicação no buffer** (contagens, nunca conteúdo), cron, encerramentos e exports de relatório. Eventos são imutáveis pós-escrita no serviço (nem eu edito). Limite honesto documentado em `ANONYMITY.md` §3.11: query ad-hoc de operador direto no banco não gera linha externa hoje — captura statement-level (`pgaudit`) e export de conexões (Neon Scale) são roadmap ativável por upgrade.
- Toda mudança em produção exige PR aprovado (mesmo que seja eu mesmo aprovando — o registro fica).
- Um endpoint público de status mostra hash do schema em produção, pra qualquer pessoa comparar com o repo.

### 2.4 Open source como contrato moral
- Licença: **AGPL-3.0** (provisório — força quem fork e roda como serviço a publicar mudanças).
- Repositório público no GitHub desde o primeiro commit funcional.
- README explica o problema, o modelo de confiança e o porquê do open source.

### 2.5 Código legível como pré-condição de auditabilidade
- Open source só é útil se o código for auditável por humanos. Código ilegível é tão opaco quanto código fechado.
- Cada PR (mesmo solo) precisa passar lint + typecheck + build limpo.
- Antes do primeiro deploy, o código todo passa por revisão de legibilidade.
- Detalhes específicos em §7.

---

## 3. Stack técnica

Reutilizando o que já domino bem (SharpStack):

- **Framework**: Next.js 16.4.5 (App Router)
- **Linguagem**: TypeScript estrito
- **Estilo**: Tailwind CSS + tokens do design system definidos em `globals.css`
- **Auth**: Auth.js (NextAuth v5) com **provider de credenciais** (login + senha — sem magic link, decisão da diretoria). Session strategy é **JWT** como Plano B até o v5 stable resolver a limitação `UnsupportedStrategy` de Credentials + database sessions (TODO.md). A sessão dura **12 horas contadas do login** e é **reconferida no banco a cada 5 minutos** (conta ativa, mesmo papel e empresa, mesma senha) em `src/lib/auth/session-policy.ts` (decisão 09/12/2026; antes disso o "1h" documentado era só limite de inatividade, porque o Auth.js renova o cookie a cada página). A função `find_session_user` (M0009) e o adapter override em `src/auth.ts` ficam em standby — a migração de volta pra database é flip de uma flag. **O admin da empresa não altera e-mail de ninguém** (`updateMember`): o e-mail é o destino do reset de senha, e trocá-lo daria acesso à conta; só o `super_admin` altera, com linha na trilha.
- **Banco**: PostgreSQL no Neon
- **ORM**: Drizzle ORM
- **Isolamento multi-tenant**: helper `getCompanyContext()` em `src/lib/auth/context.ts` (camada de aplicação) + Row-Level Security no Postgres (`SET app.current_company_id` por conexão). Ver `ANONYMITY.md` §3.8.
- **Buffer de submissões**: tabela `pending_submissions` no Neon (mesma DB que `responses`, isolada por RLS + auditada por logs externos). Worker do cron diário (1×/dia, 03:00 UTC) **drena apenas ciclos já encerrados** (`runClosingShuffle`): embaralha + aplica a cascata de agrupamento sobre o conjunto final de respondentes + grava em batch em `responses`, em uma transação ACID. O agrupamento roda uma única vez, no fechamento (decisão 2026-06-09); enquanto o ciclo está ativo as respostas ficam em `pending_submissions` e **não há relatório**. Ver `ANONYMITY.md` §3.3 + §3.9–§3.11. `@upstash/ratelimit` e o cliente `@upstash/redis` que ele usa permanecem no projeto só pra **rate limit em rotas sensíveis** (login, onboarding, reset de senha); nenhuma resposta passa por Redis. **Limite honesto do buffer (revisão de 09/12/2026):** enquanto as respostas estão em `pending_submissions`, quem lê o banco com papel privilegiado liga cada linha ao avaliador pelo identificador de transação do Postgres, porque o envio grava o buffer e marca `is_completed` na mesma transação; o admin da empresa não tem esse acesso. Não escrever em doc nem em tela que "não existe vínculo" sem essa ressalva (`ANONYMITY.md` §3.11).
- **E-mail transacional**: Resend
- **Hospedagem**: Vercel
- **Deploy**: GitHub → Vercel automático
- **Logging externo**: Better Stack (decidido 2026-06-11; logger central em `src/lib/logger.ts`, vars `BETTER_STACK_*` no `.env.example`)
- **Pacotes**: npm

### Infraestrutura
Contas Vercel, Neon e Resend são da **Serraggio Consultoria e Serviços Ltda** e compartilhadas com outros produtos da empresa (ex.: SharpStack). Cada produto vive em projeto isolado dentro de cada serviço:
- Vercel: project `sonar` (env vars, deploys e logs próprios).
- Neon: projetos `sonar-prod` e `sonar-dev`, separados de qualquer outro banco da Serraggio.
- Resend: domínio próprio do Sonar verificado separadamente do domínio do SharpStack.

Dependências que **não** vamos adicionar sem discussão prévia:
- Bibliotecas de "analytics de comportamento" (Hotjar, Mixpanel, etc.) em rotas autenticadas — risco de log de identidade.
- Sentry com captura de body em rotas de submissão.
- Qualquer middleware que registre payload completo.

### Política de supply chain (2026-06-11)

- **Versões exatas** no `package.json` (`.npmrc` com `save-exact`); o `package-lock.json` é o freeze real, transitivas incluídas; CI e Vercel instalam **só** via `npm ci` — nada atualiza implicitamente.
- **Updates via Renovate com cooldown de 30 dias** (`renovate.json`): uma versão só vira PR depois de sobreviver 30 dias publicada — ataques de supply chain vivem nas primeiras horas de uma release envenenada. **Correções de segurança furam a fila** (vulnerabilityAlerts) e ainda assim chegam como PR; nada se auto-merja. Majors chegam individualmente e exigem aprovação no dashboard.
- `npm audit` advisory no CI (job não-bloqueante) + Dependabot alerts ligado no repositório.
- Mexer no lockfile sempre com `npx npm@10` (o npm 11 tira do lockfile os pacotes opcionais de outras plataformas e o `npm ci` do CI rejeita). O `renovate.json` fixa `constraints.npm: ^10` pelo mesmo motivo: até 08/12/2026 todo PR do Renovate falhava no CI por isso.
- **O cooldown vale também para as transitivas** quando o lockfile é regenerado à mão: `npx npm@10 install --before=<hoje − 30 dias>`. Sem isso, o npm resolve a versão mais nova de cada dependência indireta, inclusive uma publicada no mesmo dia. Exceção consciente: correção de segurança mais nova que o corte entra fixada explicitamente no `package.json`, com o motivo no PR.
- **`vite` fixado em 8.1.x** (devDependency + `overrides`, 08/12/2026): a partir do 8.2, o peer opcional `@vitejs/devtools` puxa `vitest@*` (5.x) e o npm 10 quebra com `Cannot read properties of null (reading 'edgesOut')`. A linha 8.1 recebe backports de segurança. Regra espelhada no `renovate.json`; remover quando o vitest for para 5.x.
- **`unzipper` forçado em 0.12.5 por `overrides`** (09/12/2026): o `exceljs` 4.4.0 pede `^0.10.11`, vulnerável a Zip Slip (GHSA-2756-j7rr-9464), e não tem versão nova para o Renovate propor. É a única exceção à regra de não forçar major por override; o motivo e a análise de alcance estão em `TODO.md`. Vem junto com `serverExternalPackages: ["exceljs"]` no `next.config.ts`: o `unzipper` novo tem um `require` opcional do SDK da AWS que o bundler não resolve, então o exceljs é carregado pelo Node em vez de entrar no bundle. As duas coisas saem juntas quando o exceljs sair do projeto ou passar a pedir uma versão corrigida.
- **O job `Audit (advisory)` aparece vermelho no PR quando há alerta "high" ou "critical" em dependência de produção**, mesmo sem bloquear o merge. Não é teste falhando. Alerta novo é triado em `TODO.md` (corrigir, ou registrar por que não é alcançável) para o check não ficar vermelho de forma permanente.
- **Renovate roda pelo app hospedado da Mend.** O app instalado em "All repositories" entra em modo **Silent** (só consulta, não abre PR nem issue). Ficou assim de 11/06 a 08/12/2026, e o Dashboard (#58) parou nesse período. Configuração correta no portal da Mend: Dependency updates **true**, Silent Mode **false**, Automated PRs **true**, Require Config File **true**, Create Onboarding PRs **false**. Sinal de saúde: o Dependency Dashboard (#58) atualizado na última semana.

---

## 4. Estrutura do repositório

```
sonar/
├── design-system/        # showcase.html gerado, referência visual
├── docs/
│   ├── ANONYMITY.md      # modelo de ameaça e mitigações
│   ├── ARCHITECTURE.md   # decisões arquiteturais
│   └── ROADMAP.md        # sprints até 15/06
├── src/
│   ├── app/              # Next.js App Router
│   │   ├── (public)/     # landing, login
│   │   ├── (app)/        # área autenticada
│   │   └── (admin)/      # área admin (cadastros, criação de ciclos)
│   ├── components/       # componentes React (espelham o design system)
│   ├── db/
│   │   ├── schema/       # Drizzle schema (uma tabela por arquivo) — auditado pra anonimato
│   │   ├── migrations/   # geradas por drizzle-kit, versionadas em git
│   │   └── index.ts      # client Neon HTTP (db); dbPool via Pool quando precisar transação
│   ├── lib/
│   │   ├── auth/         # config Auth.js + getCompanyContext() (multi-tenant)
│   │   ├── anonymity/    # shuffle worker (lê pending_submissions, aplica cascata, grava responses), validações
│   │   └── ...
│   └── styles/
│       └── globals.css   # tokens do design system
├── CLAUDE.md             # este arquivo
├── README.md             # explicação pública do projeto
└── ...
```

A árvore acima é o desenho original; a estrutura real segue esse espírito com algumas diferenças de nome (ex.: a área admin é `src/app/admin/`, não um route group `(admin)`; as rotas autenticadas de participante ficam em `src/app/(app)/`).

---

## 5. Estado atual (22/12/2026)

- ✅ V1 entregue e em uso pela Jobin: auth (login + onboarding + JWT Plano B), multi-tenancy (RLS forçada + `sonar_app`), CRUDs admin, wizard de ciclo (6 telas), pipeline anônimo completo (submit single-session → `pending_submissions` → shuffle de fechamento → `responses`), relatório + PDF do avaliado, exports do admin (PDF por avaliado + planilha de notas), e-mails (onboarding, convite, lembrete, resultados), headers de segurança, rate limit, `/api/audit/schema-hash`, `/configuracoes`, trilha externa (Better Stack), README + LICENSE.
- ✅ 48 migrations (M0000–M0047); testes vitest no CI (lint/typecheck/test/build).
- ✅ Repositório **público** no GitHub.
- ✅ Dois crons (`vercel.json`): o diário (`/api/cron/daily`, 00:00 de Brasília) e, desde a terceira rodada da diretoria, o das 8h (`/api/cron/feedback-reminders`), que só envia o lembrete de devolutiva nos três dias anteriores à data de liberação de um ciclo.
- ✅ Cron diário (`/api/cron/daily`) rodando desde 08/12/2026. Até então nunca tinha rodado com sucesso: o `CRON_SECRET` estava ausente ou divergente no ambiente Production da Vercel, e a rota respondia 401 sem log. Agora toda execução deixa uma linha na trilha: `cron.daily_run` (com `cyclesClosed`), `cron.request_rejected` (motivo do 401) ou `cron.step_failed` (etapa + nome/código do erro). Se o cron falhar, o admin vê o ciclo como "Aguardando encerramento" e encerra pelo botão.
- ✅ **Limitador de tentativas (login, reset, onboarding) deixa rastro quando falha** (09/12/2026). Ele falha aberto por decisão de projeto: se a Upstash não responde, o pedido passa. Até então isso só ia para o log da Vercel. Agora cada falha, ou um deploy de produção sem as credenciais dele, deixa `security.rate_limit_unavailable` na trilha externa. A decisão sobre falhar aberto no login está em `TODO.md`.
- ✅ Dependências atualizadas em 08/12/2026 (Next 16.4.5, Auth.js beta.32, zod, ws e as indiretas). Os alertas restantes estão triados em `TODO.md`.
- ✅ Mudanças pedidas pela diretoria em 07/12/2026 em produção (PRs #76–#97) e apresentadas à diretoria: relatório com liberação posterior e responsável pelo feedback, interpretação das perguntas, cargo e líder direto, filtro de comentários, autoavaliação identificada, relatório orientado a desenvolvimento, reset de senha.
- 🔄 **Em validação: segunda rodada da diretoria (14/12/2026), em produção desde o mesmo dia** (PRs #98–#106, M0045 e M0046; `db:check` sem erro no `dev` e em produção). Cinco mudanças: todos os avaliadores anônimos (desfaz a avaliação identificada do responsável pelo feedback, M0043, para ciclos novos), introdução com declaração antes da avaliação, comentário por seção, cabeçalho da avaliação e prefácio no PDF. As decisões estão na §6. Falta o ciclo de teste; o roteiro está no **`TODO.md`**.
- 🔄 **Terceira rodada da diretoria (21/12/2026): implementada, aguardando aplicação e merge** (PRs #110–#118, M0047). Cinco pedidos: o responsável pelo feedback libera o relatório antes da data, placar de devolutivas liberadas na página do ciclo, lembrete por e-mail nos três dias anteriores à data, seção de convergências no relatório e um segundo administrador na Jobin (ação "Tornar administrador", só do `super_admin`). As decisões estão na §6. **A M0047 precisa ser aplicada no `dev` e em produção antes do merge do PR dela (#113) e dos seguintes**; a ordem e o roteiro do ciclo de teste estão no **`TODO.md`**.
- ⬜ Cláusula contratual com Jobin não revisada juridicamente.

**Próximo marco**: aplicar a M0047, mergear a fila da terceira rodada na ordem e rodar um ciclo de teste pelos dois roteiros do `TODO.md` (o da terceira rodada e o da segunda, que ainda não foi executado).

---

## 6. Decisões pendentes

Nenhuma aberta hoje. As quatro originais foram decididas (registro mantido pra rastreabilidade; decisão nova que afete arquitetura entra aqui antes de virar código). As da segunda e da terceira rodada da diretoria vêm depois delas.

1. **Serviço de logging externo** → **Better Stack** (2026-06-11). Logger central em `src/lib/logger.ts`; workspace separado; detalhes e limites em `ANONYMITY.md` §3.11.
2. **Hash do schema em produção** → **runtime** (2026-06-10). `GET /api/audit/schema-hash` lê o catálogo na hora — hash commitado poderia envelhecer; o catálogo não.
3. **Licença** → **AGPL-3.0** (confirmada 2026-06-11). Arquivo LICENSE + campo `license` entram no PR do README (pré-repo-público).
4. **Onde o worker de shuffle roda** → **Vercel Cron** (1×/dia 03:00 UTC, `vercel.json`), com o encerramento manual drenando na hora. O limite de 60s não morde no volume V1; revisitar só se o shuffle crescer.

### Segunda rodada da diretoria — decididas em 14/12/2026

Cada uma migrou para a §2, `PRODUCT.md` e `ANONYMITY.md` no PR que a implementou (fila no `TODO.md`). As quatro estão implementadas.

5. **Todos os avaliadores anônimos** (PRs 3 a 5, M0045; implementada, ver §2.1 e `ANONYMITY.md` §3.13). O responsável pelo feedback deixa de ter avaliação identificada nos ciclos novos: avalia numa categoria anônima comum e continua lendo o relatório para a devolutiva. Isso bate na regra da §2.1 (quem lê um relatório que contém as próprias respostas consegue subtraí-las, `ANONYMITY.md` §3.13). Por isso **o quórum passa a ser contado sem a resposta do próprio responsável, só no grupo em que ele está**:
   - o relatório existe com 2 respondentes anônimos além dele (3 quando ele avaliou; continua 2 quando não avaliou);
   - o grupo em que ele está só aparece separado com 3 pessoas além dele; os outros grupos continuam separando com 3;
   - medido em 200 composições sobre o `simulateGrouping` (0–4 liderados, 0–4 pares, 1–2 líderes com o responsável entre eles, 0–3 gestores): sem a regra, em 4 o responsável leria as respostas de exatamente uma pessoa e em 62 sobrariam só 2 pessoas no grupo dele; com a regra, 0 e 9, todas como "Geral". Custo: 4 composições perdem o relatório e 62 ficam com grupos mais largos;
   - alternativa descartada: quem avaliou não lê o relatório. Não há subtração nenhuma, mas outra pessoa teria de conduzir a devolutiva;
   - limite honesto: o responsável sempre conhece o agregado exato dos outros do grupo dele (pelo menos 2 pessoas, ou 3 quando o grupo aparece separado; quando todos deram a mesma nota, o agregado é a nota de cada um), e a visão do líder deixa de aparecer como série própria no relatório;
   - ciclos já ativados com a avaliação identificada ficam como estão: as respostas são imutáveis e foram dadas sob aquele aviso. A autoavaliação continua identificada;
   - o líder direto passa a vir sugerido como avaliador em "Líderes" na Tela 5, porque a ativação deixa de criar a avaliação dele sozinha;
   - a M0045 é aditiva (afrouxa os gatilhos da M0042/M0043); o gatilho que proíbe uma avaliação identificada nova fica para a migration de travas, depois que o último ciclo do modelo antigo encerrar.
6. **Comentário por seção** (PRs 6 a 8, M0046; implementada, ver `PRODUCT.md` §3.5 e `ANONYMITY.md` §3.4). Um campo no fim de cada seção e um segundo toggle na Tela 1 ("obrigatório por seção"); com o toggle desligado, o campo aparece como opcional. O comentário por pergunta e o toggle dele não mudam. As linhas vão nas **mesmas tabelas** (`pending_submissions` e `responses`), com um CHECK que garante uma das duas formas (pergunta com nota, ou seção com comentário e sem nota). Motivo: as regras de quem lê `responses` já mudaram quatro vezes (M0037, M0041, M0042, M0043), e uma segunda tabela teria de espelhá-las para sempre; uma regra aplicada numa e esquecida na outra seria vazamento. Ciclos já ativos ficam sem o campo.
7. **Introdução com declaração e propósito obrigatório** (PR 1). Antes do formulário, a pessoa vê quem avalia, o cargo, o período avaliado e o propósito do ciclo, e marca "Declaro que li e entendi o período avaliado e o propósito desta avaliação". A declaração vive só na tela: não é gravada nem registrada em log. O propósito passa a ser obrigatório na Tela 1 para ciclos novos. No cabeçalho da avaliação, nome, cargo (o congelado no ciclo, M0040) e período ficam em evidência; isso substitui a decisão de 07/12/2026 de mostrar o período só como texto.
8. **Prefácio no PDF** (PR 2). Depois da capa e antes de qualquer dado: período avaliado, propósito e "Como ler este relatório".

### Terceira rodada da diretoria — decididas em 22/12/2026

Pedidos de 21/12/2026. As cinco estão implementadas; cada uma migrou para a §2, `PRODUCT.md` e `ANONYMITY.md` no PR que a implementou (fila no `TODO.md`). Nenhuma cria leitor novo de relatório nem dado novo sobre respostas.

9. **Liberação antecipada pelo responsável pelo feedback** (PRs 3 a 5, M0047; implementada, ver `ANONYMITY.md` §3.15 e `PRODUCT.md` "Devolutivas"). Um botão na página da devolutiva libera o relatório daquele avaliado antes da data do ciclo. A data continua valendo para quem não for liberado.
   - a liberação é uma linha numa tabela nova, `report_releases` (ciclo, avaliado, quem liberou, quando), **só de inserção**: sem UPDATE nem DELETE para `sonar_app`, então a liberação não se desfaz. `cycles.report_release_at` e `cycle_evaluatees` não mudam;
   - **só o responsável pelo feedback daquele avaliado libera**, com o ciclo encerrado e antes da data. O admin não libera; acompanha pelo placar (decisão 10). Motivo: o botão registra que a conversa de devolutiva aconteceu, e quem sabe disso é quem a conduziu;
   - "o avaliado já lê" passa a ser "a data chegou **ou** existe a linha de liberação". A regra roda nos mesmos três lugares da M0041, que precisam concordar: as 4 policies de leitura do avaliado, `getReportStatus` com os chamadores dele, e a escolha dos destinatários de e-mail (o aviso sai para a pessoa na hora da liberação; o envio da data pula quem já foi liberado);
   - quem ficou **sem quórum** também é liberado: o botão vira "Liberar aviso" e o avaliado passa a ver, antes da data, que não houve relatório. Sem isso o responsável teria uma pendência que nunca fecha;
   - anonimato: a liberação muda **quando** o avaliado lê, não **o que** ele lê. A linha guarda o responsável (já conhecido de todos no ciclo) e o instante de um ato de gestão, não de uma resposta.
10. **Placar de devolutivas na página do ciclo** (PR 6; implementada, ver `PRODUCT.md` "Detalhes do ciclo"). Para cada responsável, "X de Y liberados", sem os nomes dos avaliados. Y são todos os avaliados sob responsabilidade dele, com ou sem relatório. Alternativa descartada: contar só quem tem relatório. O admin que avaliou alguém junto com uma única outra pessoa não lê o veredito de quórum dessa pessoa (M0037), e o denominador mudaria conforme quem olha. Limite honesto: o placar conta cliques no botão; o sistema não comprova que a conversa aconteceu.
11. **Lembrete de devolutiva** (PR 7; implementada, ver §7 "Cron das 8h" e `PRODUCT.md` §3.10). Segundo cron, `0 11 * * *` (8h de Brasília; o Brasil não tem horário de verão desde 2019), em rota própria com o mesmo `CRON_SECRET`. Envia e-mail ao responsável que ainda tem alguém por liberar, **só nos três dias anteriores à data de liberação** (D-3, D-2 e D-1), com a data e a quantidade pendente, sem nomes de avaliados. Um marcador por ciclo impede um segundo envio no mesmo dia. O cron diário das 00:00 não muda.
12. **Convergências no relatório** (PR 1; implementada, ver `PRODUCT.md` "Meu relatório"). Entre as oportunidades e as divergências, na tela e no PDF: as perguntas em que a autoavaliação ficou a até 0,5 ponto da média dos avaliadores. É o complemento exato do corte de divergência ("mais de 0,5"), então nenhuma pergunta cai nas duas listas. Mostra até 3, as mais próximas primeiro, com a contagem "em N de M perguntas": com poucos avaliadores os empates são comuns, e a contagem diz mais que a lista. Não usa dado novo: as duas notas já aparecem no relatório.
13. **Promoção a administrador pelo `super_admin`** (PR 2; implementada, ver `PRODUCT.md` "Cadastro de colaboradores" e `ANONYMITY.md` §3.8.1). Ação "Tornar administrador" em Colaboradores, exclusiva do `super_admin`, com evento tipado na trilha externa. Substitui a regra do `PRODUCT.md` de que promoção é operação de banco: um script local não deixa linha na trilha. O admin da empresa continua sem promover ninguém. Uma empresa pode ter mais de um admin, e a regra de subtração (M0037) vale para o novo admin desde o primeiro acesso, porque é calculada na leitura a partir das avaliações que ele já concluiu. Rebaixar um admin fica fora desta rodada.

---

## 7. Padrões de código

### TypeScript
- `strict: true` no `tsconfig.json`.
- Nunca usar `any`. Em casos genuinamente desconhecidos, `unknown` + narrowing.
- Tipos de domínio (User, Cycle, Assignment, Response, Question, Template) definidos em `src/lib/types.ts` ou inferidos do Drizzle schema via `InferSelectModel` / `InferInsertModel`.
- **Datas sempre no horário de Brasília**, lidas e formatadas por `src/lib/dates.ts` (`formatDateBRT`, `toDateInputBRT`, `parseEndDateBRT`...). O servidor roda em UTC, e um prazo que termina às 23:59 de Brasília já é o dia seguinte lá. O ESLint (`eslint.config.mjs`) barra os getters de hora local (`getDate`, `getMonth`...), `toLocaleDateString` e `Intl.DateTimeFormat` fora desse arquivo.

### React / Next
- Server Components por padrão. `'use client'` só quando necessário (interatividade, hooks).
- Server Actions pra mutações simples; rotas API pra integrações externas (webhooks, cron).
  - **Exceção: o envio da avaliação é a rota `POST /api/avaliacoes`** (decisão 08/12/2026). O id de uma server action muda a cada deploy, e o proxy redireciona para o login um POST de página sem sessão; nos dois casos o formulário seria desmontado e as respostas perdidas. A rota responde sempre um JSON tipado (`src/lib/evaluations/submit-result.ts`) e verifica a origem (CSRF), a sessão e o usuário ativo por conta própria. Formulário longo que guarda respostas só em memória segue o mesmo modelo.
- Não usar `<form>` HTML em artifacts ou em telas que façam mutação JSON — usar handlers explícitos.
- O `src/proxy.ts` cobre **apenas rotas de página**. Rotas `/api/*` são deliberadamente excluídas do matcher e validam sessão **internamente** via `await auth()` no início de cada handler que precisa de autenticação. Razão: APIs frequentemente têm necessidades de validação custom (webhooks com assinatura, integrações com tokens próprios, endpoints com autenticação opcional) que um proxy genérico não consegue expressar uniformemente sem virar uma árvore de exceções. Manter a validação local também deixa cada handler legível isoladamente — quem audita uma rota não precisa cruzar com o `proxy.ts` pra entender o que ela aceita. (Next.js 16 renomeou a convenção de `middleware.ts` pra `proxy.ts` pra desambiguar do middleware estilo Express; é o mesmo conceito.)

### Estilo
- Tailwind v4 com tokens do design system mapeados via `@theme inline` em `globals.css`. **Nunca** valores hardcoded.
  - ✅ Forma canônica (utility do Tailwind): `bg-surface-card`, `text-text-primary`, `border-sonar-500`
  - ✅ Fallback aceito (CSS variable direta): `bg-[var(--surface-card)]`
  - ❌ Cor literal: `bg-[#f7f9fb]`
- Como o `@theme inline` mantém `var()` na classe final, o toggle de tema via `data-theme="dark"` em `<html>` é reativo em runtime sem rebuild.
- Componentes do design system em `src/components/ui/` espelhando o que está em `design-system/showcase.html`.
- Modo dark via `data-theme="dark"` em `<html>`. Nunca usar `dark:` do Tailwind diretamente — sempre via CSS variables.

### Banco / Drizzle
- Toda alteração de schema passa por migration explícita (`drizzle-kit generate` → revisar SQL → `drizzle-kit migrate`). **Nunca** `drizzle-kit push`, nem em produção nem em dev.
- A migration vai primeiro para o branch `dev` do Neon (`npm run db:migrate:dev` + `npm run db:check:dev`, que leem o `.env.dev.local` via `scripts/db-dev.mjs` e se recusam a rodar contra o mesmo endpoint do `.env.local`), depois para produção (`npm run db:migrate`, com um ponto de restauração antes: um branch do Neon criado a partir de produção), e só então o PR é mergeado. Depois de cada aplicação, `npm run db:check` (ou `db:check:dev`) precisa terminar sem erro.
- Schema é uma **pasta** (`src/db/schema/*.ts`), uma tabela ou tabelas-de-um-bloco por arquivo. Re-exports centralizados em `src/db/schema/index.ts`.
- Comentários SQL no schema explicando *por que* uma decisão foi tomada (especialmente nas tabelas relacionadas a anonimato).
- Toda tabela com escopo de empresa carrega `company_id` (FK pra `companies`) e tem RLS habilitado. `super_admin` opera transversal — sem `company_id`.
- Antes de mergear qualquer mudança em `src/db/schema/`, revisar o diff com lupa pra anonimato e pra isolamento multi-tenant.
- **Soft-delete via `is_active`** em toda tabela tenant-scoped referenciável por dado histórico (`responses`, audit logs, assignments futuros, etc.). Hard-delete quebra integridade referencial e auditoria; UI trata `is_active = false` como "arquivado", não deletado. Tabelas de junction (`template_questions`, etc.) **não** precisam — deletar a linha desfaz vínculo sem perda histórica.
- **Estado "pendente de onboarding" via `users.onboarding_completed`, NÃO via `password_hash` NULL** (M0011). Member criado pelo admin não escolhe senha; o CRUD gera uma **senha provisória aleatória server-side**, faz bcrypt dela e grava o hash — `users.password_hash` permanece `NOT NULL`. A provisória **nunca** é exibida, logada ou retornada (regra "Credenciais e segredos" §7 vale aqui também): ela só existe pra armar uma linha de auth completa e válida. O member recebe link de onboarding por e-mail (M0012) e seta a senha real via `consume_onboarding_token` (M0010), que também vira `onboarding_completed = true`. **Não "relaxe" o `NOT NULL`**: `password_hash` NULL seria linha de auth estruturalmente inválida — todo caminho que toca senha (login, onboarding, reset futuro) ganharia um branch NULL multiplicando a superfície onde um NULL escapa como "autenticado". `find_user_for_login` (M0007) já trata hash provisório como senha errada (genérico `invalid_credentials`, sem distinção). Pendente é criado `is_active = true` (reserva slot de `max_users` — PRODUCT.md §3.9); o estado é derivado de `onboarding_completed`, não de `is_active`.

### Banco — Regras de RLS (não-negociáveis)
- Toda tabela com policies recebe `ENABLE` **e** `FORCE ROW LEVEL SECURITY` na mesma migration. `ENABLE` sem `FORCE` é considerado bug — code review rejeita.
- O role da aplicação (`DATABASE_URL`) é `sonar_app`, **sem `BYPASSRLS`**. `neondb_owner` é usado apenas por migrations e ferramentas administrativas via `DATABASE_URL_UNPOOLED`. Setup detalhado em `docs/ANONYMITY.md` §3.8.1.
- Toda tabela nova requer `GRANT SELECT, INSERT, UPDATE, DELETE ... TO sonar_app` explícito na mesma migration que a cria. `ALTER DEFAULT PRIVILEGES` (0003) é rede de segurança; o `GRANT` explícito fica no SQL pra clareza de revisão.
- Migrations que façam DML (seeds, defaults, INSERT/UPDATE/DELETE de dados) levam `set_config` das session variables antes do DML. Nuance (auditoria 2026-06-11): isso é necessário **quando o runner não tem `BYPASSRLS`** — `neondb_owner`, que roda as migrations hoje, **tem** `BYPASSRLS` na plataforma Neon e ignora até FORCE RLS, então o `set_config` é redundante nele. Mantemos a regra como defesa em profundidade de custo zero: protege qualquer replay por role restrito e sobrevive a um hardening futuro que revogue o BYPASSRLS. DDL puro (`CREATE TABLE`, `ALTER TABLE`, etc.) não precisa — DDL não passa por RLS.
- Quando uma tabela precisa de privilégios **menores** que o default (ex.: `SELECT` only, ou `SELECT + INSERT` para tabela append-only), `GRANT` explícito não basta — é preciso `REVOKE` explícito dos privilégios extras que `ALTER DEFAULT PRIVILEGES` (M0003) concede automaticamente. Caso contrário, `sonar_app` herda os 4 DML completos via a default chain. Precedente: M0005 (caught by the 5º check do `db:check`, que valida a contagem total de grants).
- Funções `SECURITY DEFINER` são bypass deliberado de RLS e pertencem ao núcleo de auth. Toda função desse tipo exige justificativa explícita em `docs/ANONYMITY.md` §3.8.1. Hoje existem **cinco**, todas estritamente necessárias pro ciclo de autenticação: `find_user_for_login` (M0007, lookup pré-login com defesa de timing), `find_session_user` (M0009, hidratação de sessão por token), `consume_onboarding_token` (M0010, reescrita na M0012 — consome o token e ativa a conta; single-use race-safe; guards alinhados ao modelo M0011 de pendente), `create_onboarding_token` (M0012, emissão de token controlada — raw gerado no Node, só o sha256 persiste) e `peek_onboarding_token` (M0036, validação read-only do link antes de renderizar o formulário — boolean-only, sem consumir; revisão arquitetural aprovada 2026-06-12). Desde a M0044 as três funções de token recebem um propósito (`onboarding` | `password_reset`) e servem também ao "Esqueci minha senha", sem porta nova; um token só vale para o próprio propósito. Uma sexta aparecer no codebase exige discussão arquitetural **antes** do commit — não pode ser commit casual. A regra existe porque cada `SECURITY DEFINER` é uma porta que ignora RLS; quanto menos portas, mais o sistema é auditável.

### Logging
- Logger central em `src/lib/logger.ts` só aceita **eventos tipados** (cada evento declara exatamente os campos que saem; não existe payload livre).
- Em rotas de submissão de resposta: só o evento `buffer_write` com `{ cycleId, rows }` — nunca avaliador, avaliado, notas ou comentários. Comentário recusado pelo filtro de qualidade (`src/lib/evaluations/comment-quality.ts`) não é registrado em lugar nenhum.
- Em rotas admin: log normal, mas nunca incluindo respostas individuais.
- **Erro em caminho que toca respostas é logado com `summarizeError` (`src/lib/error-summary.ts`): nome + código, nunca a mensagem nem o objeto do erro.** O Drizzle põe a query e os parâmetros na mensagem, então `console.error(err)` numa falha do shuffle imprime comentários e notas.

### Credenciais e segredos
Geração de credenciais (passwords, secrets, tokens, chaves API) é **responsabilidade exclusiva do Roberto**, executada localmente no terminal dele. Claude Code **nunca** gera, exibe, repete ou armazena credenciais reais em respostas do chat. Mesmo em desenvolvimento. Mesmo "só pra colar". Mesmo se Roberto pedir.

Razão: o chat é um transcript persistente — logado, armazenado, potencialmente exposto a terceiros (suporte, debugging, compliance). Uma credencial que aparece no chat já vazou, independente de ser dev ou produção. O padrão é o que importa; relaxar em dev cria hábito que reaparece em prod.

Quando uma credencial precisa ser configurada, o procedimento correto é:

1. Claude Code documenta no `.env.example` com placeholder e instruções de geração (ex.: `<run: openssl rand -hex 32>`).
2. Roberto executa o comando no próprio terminal.
3. Roberto cola o resultado em `.env.local` sem mostrar no chat.

Esta regra vale também pra credenciais já existentes — Claude Code nunca lê `.env.local`, nunca pede pro Roberto colar o valor "só pra confirmar", nunca eco em mensagem. Se uma rota precisa testar conectividade, a verificação acontece via comando que **não imprime** o segredo (`db:check` faz exatamente isso — conecta usando `DATABASE_URL` mas só reporta sucesso/falha).

Incidentes anteriores:
- 12/05/2026 — senha do `sonar_app` vazou em stderr durante setup do papel; documentado em commit `441aa65`.
- 13/05/2026 — `AUTH_SECRET` gerado e exibido no chat durante passo 7 da Sprint 0; esta regra foi formalizada em resposta.

### Commits
- Mensagens claras em inglês (convenção comum), formato: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`.
- Cada commit deve passar lint + typecheck. Sem WIP no main.

### Legibilidade — código será auditado publicamente
Este projeto é open source. O código será lido por colaboradores céticos, clientes, jornalistas, devs avaliando a qualidade. Legibilidade é **feature**, não preferência.

- **Funções curtas**: idealmente <50 linhas, raramente >80. Se passar disso, refatora.
- **Nomes descritivos**: variáveis e funções explicam o que são (`evaluatorRole`, não `role`; `pendingSubmissions`, não `data`; `shuffleAndPersist`, não `process`). Sem abreviações ambíguas.
- **Comentários explicam *por quê***, não *o quê*. Código já explica o quê.
- **Comentários-âncora em rotas sensíveis**: arquivos relacionados a anonimato (`src/lib/anonymity/*`, `src/lib/evaluations/submit.ts`, `src/app/api/avaliacoes/route.ts`, `src/db/schema/*`) devem ter um comentário no topo explicando a decisão de privacidade que aquele código implementa e referenciando a seção correspondente em `docs/ANONYMITY.md`.
- **Zero código morto**: sem funções não-usadas, sem imports não-usados, sem `// commented out` esquecido.
- **TODOs com responsável e contexto**: `// TODO(roberto, v1.1): suportar rascunho de avaliação` — não TODOs órfãos.
- **Tipos exportados de forma central**: tipos de domínio em `src/lib/types.ts` ou inferidos do Drizzle schema. Evita duplicação e divergência.
- **Funções puras quando possível**: lógica de negócio (cálculo de agregação, regra de agrupamento de classes, validação de mínimo) em funções puras, testáveis isoladamente, sem side effects.

### CI

GitHub Actions roda em push/PR pra `main`: `lint`, `typecheck`, `build` em paralelo. Workflow em `.github/workflows/ci.yml`. Sem secrets — o job `build` injeta placeholders pra `AUTH_SECRET` e `DATABASE_URL` porque a build do Next não conecta no banco nem assina tokens, só precisa que as vars existam em `process.env` quando os módulos forem importados.

`db:check` fica **fora** do CI: ele precisa de um banco de verdade e de credenciais. O branch `dev` do Neon existe e recebe cada migration primeiro, mas o `db:check:dev` é rodado à mão. Um job de CI apontando para um branch dedicado, com a `DATABASE_URL` correspondente como secret no repositório, continua pendente.

O job `test` (vitest) já roda no workflow ao lado de lint/typecheck/build.

### Operação

**Branch `dev` do Neon.** O `.env.dev.local` tem só `DATABASE_URL` e `DATABASE_URL_UNPOOLED` do branch `dev` (mesmos papéis do `.env.local`) e fica fora do git pela regra `.env*`. `npm run db:migrate:dev` e `npm run db:check:dev` leem esse arquivo e se recusam a rodar se faltar uma chave ou se alguma URL apontar para o mesmo endpoint do `.env.local`. O `drizzle-kit migrate` aplica as migrations do checkout atual, então rode a partir do branch que contém a migration.

**Cron diário.**
- Execução bem-sucedida: a linha `daily_run` nos logs da Vercel e o evento `cron.daily_run` no Better Stack, com `cyclesClosed`.
- Recusa: `cron.request_rejected`, com a rota (`daily` ou `feedback_reminders`) e o motivo (`secret_not_configured`, `header_missing` ou `header_mismatch`). Falha: `cron.step_failed`, com a etapa (`close_cycles`, `closing_shuffle`, `reminders`, `results`), o nome e o código do erro; `fatal: true` quando a execução parou ali e respondeu 500. Nenhuma das três linhas significa que a Vercel não chamou a rota.
- Os erros `Failed to find Server Action "x"` nos logs não são do cron: são sondas automáticas de scanners (POST com cabeçalho `Next-Action: x`, procurando a CVE-2025-55182). A versão em uso já tem a correção.
- Se o `CRON_SECRET` for trocado, a variável precisa estar marcada para **Production** e o deploy de produção precisa ser refeito; sem isso a rota responde 401.
- O botão "Run" da Vercel **executa o job real** (fecha ciclos com janela vencida, drena o buffer, envia lembretes e resultados). Antes de usá-lo, rodar o preview somente leitura (`scripts/smoke-cron-preview.mjs`, local e fora do git), que lista o que o cron faria agora.

**Cron das 8h (`/api/cron/feedback-reminders`, `0 11 * * *` UTC).**
- Um trabalho só: lembrar o responsável pelo feedback que ainda tem alguém por liberar, em D-3, D-2 e D-1 da data de liberação do ciclo. Nos outros dias não encontra nada e não envia nada. Não toca em resposta nenhuma: lê ciclos, responsáveis e liberações, e grava `cycles.last_feedback_reminder_at`.
- Usa o mesmo `CRON_SECRET` do cron diário. A regra dos dias está em `src/lib/cycles/feedback-reminder-schedule.ts` (dias do calendário de Brasília).
- Toda execução deixa `cron.feedback_reminders_run` na trilha, com `cycles`, `sent` e `failed` (zeros fora da janela de três dias). Falha: `cron.step_failed` com a etapa `feedback_reminders`.
- O botão "Run" envia e-mails de verdade se houver ciclo na janela. Rodar duas vezes no mesmo dia não reenvia: o ciclo já está marcado. O preview local lista o que seria enviado (passo 5).
- O plano Pro da Vercel dispara no minuto agendado; no Hobby o disparo cairia em qualquer minuto da hora.

---

## 8. Como trabalhar comigo

### Antes de codar
- Sempre confirma a abordagem antes de gerar código grande. Nada de "cuspir 500 linhas e ver no que dá".
- Se uma decisão envolve as decisões pendentes da §6, **pergunta antes de assumir**.
- Se uma feature conflita com os princípios da §2, **levanta a contradição** antes de implementar.

### Durante
- Prompts longos podem ser quebrados em partes — eu peço quando precisar.
- Não edita `.env.local` nunca. Eu edito manualmente. Se uma variável nova é necessária, lista o que e por quê, e eu adiciono.
- Antes de instalar pacote novo, confirma comigo (especialmente se tocar em logging, auth ou banco).

### Comunicação
- Tom direto, sem floreio. Sou solo founder e meu tempo é apertado — informação densa por linha.
- Pode pushback nas minhas ideias quando tiver razão técnica. Discordância honesta > concordância confortável.
- Português no chat, inglês no código e nos commits.

### O que evitar
- Linguagem comercial / "marketingueira". Tom é técnico e honesto.
- "Pode até funcionar". Ou funciona ou não funciona.
- Sugestões fora de escopo no meio de uma tarefa. Anota pra depois.

---

## 9. Referências cruzadas

Estes documentos vivem em `docs/` e são fontes de verdade pra suas respectivas áreas. Quando uma tarefa toca em uma dessas áreas, **leia o documento correspondente antes de propor solução**:

- **`docs/ANONYMITY.md`** — modelo de ameaça, mitigações de privacidade, limites honestos. Consulta sempre que tocar em: schema, rotas de submissão, worker de shuffle, logging, geração de relatório.
- **`docs/COMMENTS_RISK.md`** — explicação pública sobre risco de comentários obrigatórios. Linkado pelo aviso no wizard de criação de ciclo. Consulta quando tocar em: configuração de comentários, UX da tela de resposta.
- **`docs/PRODUCT.md`** — especificação funcional completa: mapa de telas, modelo conceitual, regras de negócio, wizard de criação de ciclo, regras de agrupamento de classes. Consulta sempre que tocar em: telas, fluxos, validações de negócio.
- **`docs/ROADMAP.md`** — sprints, marcos, escopo MVP vs V1.1. Consulta pra entender o que entra em qual sprint e o que está fora de escopo do MVP.
- **`design-system/showcase.html`** — referência visual e fonte dos tokens (cores, espaçamentos, easings, componentes). Quando criar um componente novo, espelha o que está aqui.

---

## 10. Lembretes finais

- Esse projeto tem **prazo apertado** (5-6 semanas) e **requisito ético explícito**. Quando bater dúvida entre "rápido" e "correto pro anonimato", correto vence sempre.
- Nunca relaxa em coisas relacionadas a §2, mesmo quando estiver atrasado. É melhor adiar uma feature do que entregar com vazamento de identidade.
- Quando algo te der pé atrás, fala. Esse é o tipo de projeto onde "achismo silencioso" custa caro.
