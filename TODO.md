# TODO

> Itens que apareceram durante o desenvolvimento e não bloqueiam o roadmap.
> Cada um tem contexto suficiente pra retomada futura.

---

## Sprint 2 — pós Sprint 1 dia 3 (schema 360 completo)

### Wirar cycle_run_daily ao Vercel cron

`cycle_run_daily()` está em produção, SECURITY INVOKER. Falta a
route `/api/cron/daily` que:
1. Autentica via header secret (CRON_SECRET env var).
2. Estabelece super_admin context via `withTenant(adminCtx, ...)`.
3. Chama `SELECT cycle_run_daily()` e loga o JSON retornado.

Configurar Vercel `vercel.json` com cron schedule (`0 3 * * *` = 03:00
UTC diário). Documentar em README como rodar manualmente em dev
(curl + secret).

### Logs externos pra pending_submissions

ANONYMITY.md §3.11 afirma que toda query a `pending_submissions` é
logada num serviço externo (Better Stack / Axiom) em conta separada
do app principal. Hoje isso não está wirado — pending_submissions é
acessível só via super_admin no app + RLS asymmetric, mas falta a
trilha de auditoria.

Configurar: Better Stack ou Axiom (decisão pendente, CLAUDE.md §6).
Capturar `pg_stat_statements` filtrado por queries em
pending_submissions, ou via PostgreSQL `log_statement` redirecionado.
Conta dedicada (Serraggio sub-conta), logs imutáveis pós-escrita.

### UI member: submissão single-session

Spec em PRODUCT.md §3.11. Cliente-side state (zero DB write
pre-submit), beforeunload guard, single-session atomic submit que
INSERTa N pending rows + UPDATEs cycle_assignments.is_completed=true
em uma transação ACID via server action.

### UI member: dashboard "Meu relatório"

Eye-icon toggle (Itaú pattern). Tabela com pesquisas pendentes +
score geral atual. Spec em PRODUCT.md §2.2.

### UI admin: CRUD pool

Sprint 1 dia 4-7. Telas: sections, questions, templates (cargo →
template), evaluator_role_categories (sub-screen). Spec em
PRODUCT.md §2.3.

### UI admin: criar ciclo (wizard)

Spec em PRODUCT.md §2.3 (Tela 3 do wizard — composição
template/seções/perguntas, dois períodos de data, has_self_assessment
toggle, comments_required toggle).

### response_final_comments

Spec de produto pendente. Comentário livre geral por pesquisa
(diferente dos `responses.comment` per-question). Adicionar tabela
separada com mesmo padrão anônimo (sem evaluator_id, inserted_at_day
DATE, super_admin only RLS pra escrita, member/admin SELECT
SELECT-only). Cabe discussão UX (um campo aberto ao fim da pesquisa?
opcional? obrigatório quando o ciclo tem comments_required?). Out
of scope da Parte 5 (M0017).

---

## Documentação pendente

### PRODUCT.md §X.5 (auto-avaliação) + ANONYMITY.md §3.9.4 — flag has_self_assessment

A M0016 introduziu `cycles.has_self_assessment` (boolean NOT NULL
DEFAULT true). Quando true, `populate_cycle_self_assignments` insere
uma auto-avaliação por avaliado em draft → active. Quando false, o
trigger `validate_cycle_assignment` (INVARIANT 3) rejeita INSERT
manual de self-pair.

Reescrita pendente em `docs/PRODUCT.md` §X.5:

ANTES (V1 original): "Member sempre tem 1 assignment de self,
criado automaticamente."

DEPOIS (V1 final, M0016): "Auto-avaliação é configurável por ciclo
via flag `cycles.has_self_assessment` (default true). Quando
ativada, o sistema cria 1 assignment de self por avaliado no
momento draft → active (trigger
`trg_cycles_create_snapshot_on_activate` chama
`populate_cycle_self_assignments`). Quando desativada, nenhuma
auto-avaliação é gerada; qualquer tentativa de INSERT direto com
evaluator_id = evaluatee_id é rejeitada por trigger."

E em `docs/ANONYMITY.md` §3.9.4 (ou seção sobre `cycle_assignments`):
mencionar que o admin pode optar por DESLIGAR self num ciclo, com
trigger garantindo que essa preferência não pode ser violada por
INSERT manual.

Out of scope da Parte 4 (M0016) — fica pra próximo PR de docs.

### ANONYMITY.md §3.12 — exceção super_admin bypass em reject_snapshot_mutation

A M0015 introduziu o trigger `reject_snapshot_mutation` nas 5
tabelas `cycle_snapshot_*`. Imutabilidade default; bypass quando
`app.current_user_role = 'super_admin'`. O bypass existe pra
permitir `ON DELETE CASCADE` quando super_admin remove um cycle de
teste (sem o bypass, a cascade falha no primeiro snapshot row e o
DELETE não acontece).

Adicionar parágrafo em `docs/ANONYMITY.md` §3.12 documentando:

1. A imutabilidade declarada em §3.12 tem UMA exceção técnica: o
   super_admin bypass.
2. Razão: `ON DELETE CASCADE` de `cycles` dispara o trigger nos
   snapshot rows; sem bypass, super_admin não consegue limpar dados
   de teste.
3. Mitigação: super_admin (Serraggio) opera raramente e
   intencionalmente; toda sessão SQL super_admin é logada no serviço
   externo de auditoria (§3.11). Quem audita o histórico tem trilha
   completa.
4. Por que admin/member NÃO têm bypass: ataques realistas de
   manipulação de relatório vêm de admin (insider), não de
   super_admin (entidade contratualmente responsável). Admin precisa
   ser bloqueada loud; super_admin opera com confiança contratual +
   log externo como rede.

Não é mudança de design — só explicitar a exceção que o código já
implementa. Out of scope da Parte 3 (M0015); fica pra próximo PR de
docs (Parte 4 ou separado).

---

## Dívidas técnicas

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

### "Esqueci minha senha" (Sprint 2/3 — pós-onboarding maduro)

Não existe fluxo de reset de senha. Hoje senha real só é definida no
onboarding (`consume_onboarding_token`). Reset precisa de um token
análogo ao de onboarding (provável reuso da mesma máquina: token
hashed + SECURITY DEFINER de consumo). Fazer **depois** do fluxo de
onboarding estar maduro e em produção — não antes, pra não desenhar
duas vezes. Não bloqueia MVP (admin pode reenviar onboarding como
workaround manual nesse meio-tempo).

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

### Gate B: /onboarding precisa allowlist no matcher do proxy

Smoke do Gate M0012-app A confirmou: click no CTA do e-mail leva
pra /login?from=/onboarding porque proxy.ts considera /onboarding
rota autenticada. Padrão correto: idêntico ao /login do Sprint 0 —
exclusão explícita do matcher. É o mesmo bug arquitetural do favicon
(Dia 4): rota pré-auth precisa de allowlist explícita.

Allowlist atual: api|_next/static|_next/image|_next/data|favicon.ico|
icon.svg|apple-icon|opengraph-image|twitter-image|sitemap.xml|
robots.txt|manifest|login

Adicionar: |onboarding — rota pré-auth onde o member chega via link
de e-mail, sem sessão prévia (vai justamente definir senha pra ter
sessão). Atualizar o comment do matcher mencionando /onboarding +
a razão. Fix acoplado à criação da tela em Gate B. NÃO mexer agora
(não é blocker do commit do Gate A — o pipeline de e-mail funciona;
só o landing falha, e a tela ainda não existe).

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
- **Persistir empresa selecionada do super_admin via cookie.** Hoje
  o default do filtro é "primeira empresa por nome", que muda
  inesperadamente quando uma 2ª empresa entra. UX melhor: lembrar a
  escolha por super_admin (cookie). Comment `TODO` em
  `EmpresaFilter.tsx`.
- **`unaccent` para busca com acentos.** `listMembers` usa ILIKE
  simples (accent-sensitive): "joão" não casa "joao". Adicionar a
  extension `unaccent` + índice funcional quando o volume justificar.
  Comment `TODO` em `actions.ts` (`listMembers`).

### Tooling: `gh` CLI ausente na máquina de dev

`gh` não está instalado/autenticado localmente, então não dá pra
confirmar status do CI (GitHub Actions) de forma programática após
um push — o repo é privado e a API pública retorna 404 sem auth.
Hoje a confirmação do CI é manual (Roberto olha a aba Actions).
Resolver quando virar fricção real: `gh auth login` no terminal do
Roberto (Claude nunca toca no token) ou um endpoint/badge de status.
Não bloqueia roadmap.

### M0013 — threading `user.name` pelo caminho de auth

M0007 (`find_user_for_login`) retorna `(id, password_hash, role,
company_id, user_is_active, company_is_active)` — **sem `name` e sem
`email`**. `authorize`/`jwt`/`session` callbacks não threadam `name`.
Resultado: `session.user.name === undefined`, então a top bar
(UserMenu) exibe o e-mail.

Migration própria (concern distinto da M0012):
- `CREATE OR REPLACE find_user_for_login` incluindo `name` no
  `RETURNS TABLE` + no `SELECT`
- `authorize()` em `src/auth.ts` inclui `name` no return
- Module augmentation em `context.ts` cobre `name` em `Session` e
  `User`
- JWT e session callbacks copiam `name`
- `UserMenu` remove o comment `TODO(M0012)` em `Topbar.tsx`
  (vira `TODO(M0013)` ou some) e passa `session.user.name`
- `db:check` ganha asserção sobre `name`

Os 3 testes do consume (T1-T3) NÃO estão mais aqui — entraram no
db:check da M0012 (destravados pela própria `create_onboarding_token`
como fixture).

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

### `MAX_PASSWORD_BYTES` — onboarding feito, loginAction pendente

`MAX_PASSWORD_BYTES = 64` + `MIN_PASSWORD_LENGTH = 12` foram criados
em `src/lib/auth/hash.ts` (Gate M0012-app B) e são enforçados no
`/onboarding` via `SetPasswordSchema` (zod, `Buffer.byteLength`
server-side; `TextEncoder` client-side; sem regras de composição —
NIST SP 800-63B 2024).

**Pendente:** `loginAction` (`src/app/(auth)/login/actions.ts`) ainda
NÃO enforça `MAX_PASSWORD_BYTES` antes de `verify()`. Não é risco de
segurança (bcrypt trunca a 72; uma senha > 64 bytes ainda autentica
pelos primeiros 72) mas é inconsistência: uma senha definida no
onboarding (≤ 64 bytes) sempre cabe, então o gap é teórico.
Padronizar quando tocar no login de novo (não bloqueia Sprint 1).
Por que 64 e não 72: contagem bcrypt é em bytes UTF-8 (emoji = 4
bytes); 64 é margem segura sob 72.

### Rate-limit no `/onboarding` por IP (Sprint 4)

`/onboarding` é pré-auth e consome token via `consume_onboarding_token`.
Token raw é 256-bit (não enumerável por força bruta), e o consume é
one-shot + TTL 72h — então não há vetor prático de adivinhação. Mas
rate-limit por IP é defesa-em-profundidade padrão contra abuso
automatizado (ex.: flood de tentativas pra mapear timing/erros).
`@upstash/ratelimit` já está no projeto (usado/previsto pra rotas
sensíveis — CLAUDE.md §3). Adiar pra Sprint 4 foi decisão explícita
do Gate M0012-app B; não bloqueia o fluxo. Aplicar no Server Action
`consumeOnboardingAction` (e revisitar `loginAction` no mesmo
passo).

### Migrar `next-auth` pra versão stable quando sair de beta

Atualmente pinado em `5.0.0-beta.31` (pin exato, não caret — Auth.js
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

### Login via `SECURITY DEFINER` function — implementar na Sprint 1

Pré-autenticação não tem contexto pra setar `app.current_*`, então as
policies de RLS bloqueiam tudo (fail-closed por design). Solução
documentada em ANONYMITY.md §3.8.1: função `find_user_for_login(p_email)`
`SECURITY DEFINER` que bypassa RLS e retorna apenas os campos
necessários (`id`, `password_hash`, `role`, `company_id`, `is_active`,
`company_is_active`).

Implementar na Sprint 1 junto com o wiring do Auth.js credentials
provider. Migration própria dedicada à função; código de aplicação
importa via `dbPublic` apenas na rota `/api/auth/...` (NextAuth).
Auditor que vir uma segunda `SECURITY DEFINER` no repo deve pedir
justificativa explícita — essa é a única prevista.

### Logging atual vai pra conta principal da Vercel — migrar pra conta separada

`src/lib/auth/events.ts` emite via `console.log` por enquanto, o que
significa que os eventos ficam visíveis nos logs da Vercel (e da Neon,
pra queries) — ambos sob a conta principal da Serraggio. Filosofia do
projeto (CLAUDE.md §2.3) prevê serviço de logs externos em **conta
separada, com permissões restritas onde nem eu (Roberto) consigo
editar** — essa é a propriedade auditável.

Quando definir o serviço (CLAUDE.md §6.1: Better Stack vs Axiom vs
Logtail), substituir a função `emit` em `src/lib/auth/events.ts` por
chamada ao client do serviço escolhido. Callsites não mudam. Provisionar
o serviço numa conta separada da principal (ou ao menos com IAM que
impeça edição/exclusão de logs por mim) e documentar o acesso em
`ANONYMITY.md`.

Ação pendente nesta sprint ou na Sprint 2 antes do primeiro deploy
produtivo. Até lá, `console.log` é aceitável (escopo: dev local +
preview deploys; nenhum dado real de colaborador em produção ainda).

### Configurar vitest + testes iniciais

Projeto ainda não tem test runner. Quando configurar:

1. Adicionar `vitest` + `@vitest/ui` em devDeps. Config mínima
   (`vitest.config.ts`) com alias `@/` espelhando o do `tsconfig.json`.
2. Script `test` no `package.json`.
3. Primeiros testes:
   - `src/lib/auth/events.test.ts`:
     - `redactEmail`: casos malformados (sem `@`, local vazio,
       domínio vazio, email com múltiplos `@`, string vazia, só `@`).
     - `authLog.event`: verificar em runtime que campos extras
       passados via `as any` cast são droppados pelo switch e não
       aparecem no JSON emitido (capturar `console.log` com spy).
     - `authLog.event`: `login_failure` emite `level: "warn"`,
       outros eventos emitem `level: "info"`.
   - `src/lib/auth/hash.ts`: round-trip hash/verify, plaintext vazio,
     plaintext em 72-byte boundary.
4. CI roda `test` junto com `lint` + `tsc --noEmit` + `db:check`.

Antes de Sprint 3 (Etapa C / submissão anônima), test runner DEVE
estar no lugar — testes do worker de shuffle são listados como
entrega obrigatória do sprint.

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

Trade-off honesto: revogação não é instantânea — user desativado
mantém token válido até `maxAge` (1h) expirar. Mitigação aceita pelo
threat model atual (colaboradores, não público geral). Ver entrada
seguinte ("Migrar pra database session...") sobre quando reverter.

### Migrar pra database session quando Auth.js v5 stable sair

A infraestrutura pra database sessions já está pronta — só não está
ativa enquanto o Plano B acima durar. Quando o v5 stable resolver a
restrição de `UnsupportedStrategy` (ou se decidirmos investir no
workaround de JWT-com-sessão-fake-em-DB, que rejeitamos por ora):

1. `src/auth.ts`: trocar `session: { strategy: "jwt", maxAge: 60 * 60 }`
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

### Sprint 1: toggle de tema persistente via cookie

Login atual só detecta tema do SO via `@media (prefers-color-scheme:
dark)` em `src/app/globals.css`. Não há toggle visual, não há
persistência. Cliente que prefere light em SO dark (ou vice-versa)
fica preso no que o SO diz.

Quando construirmos a nav real do sistema na Sprint 1:

- Adicionar toggle visual no top-right do nav. Referência:
  `design-system/showcase.html` `.theme-toggle` (linhas 169-171),
  com o `.pulse` em sonar-500 que dispara `tpulse` (animation 700ms,
  `--ease-pulse`) no clique.
- Persistir preferência via cookie `sonar-theme` (`light` / `dark`).
  **Não usar localStorage** — gera flash de tema errado no SSR
  porque só está disponível após hidratação. Server lê o cookie via
  `cookies()` de `next/headers` e aplica `data-theme="light"` ou
  `data-theme="dark"` no `<html>` antes do HTML sair, sem flash.
- Primeira visita (sem cookie): `prefers-color-scheme` é o default.
  Toggle escreve o cookie; visitas subsequentes usam o cookie.
- O predicate `:root:not([data-theme="light"])` na @media existente
  no globals.css garante que o cookie/data-theme sempre vence o
  OS-level preference. Conferir que ainda funciona quando o cookie
  for adicionado.

### Ampliar `@theme inline` em globals.css pra cobrir tipografia

Hoje o bloco `@theme inline` do Tailwind v4 em `src/app/globals.css`
expõe colors, surfaces, borders, text-colors, radii, shadows e
easings — mas **não** os tokens de tipografia (`--text-xs`,
`--text-sm`, `--text-base`, `--text-lg`, etc.). Consequência:
classes Tailwind `text-sm` / `text-base` usam os defaults do
framework (14px / 16px), que **não batem** com nossos tokens
(13px / 15px).

A tela `/login` (Sprint 0 passo 7) resolve isso com
`style={{ fontSize: "var(--text-*)" }}` inline — funciona, mas é
verboso e força um header explicativo em cada arquivo que usa o
padrão.

Solução: adicionar `--text-xs: var(--text-xs)` (e família) ao
bloco `@theme inline`, permitindo `<input className="text-base">`
sem drift. Custo: ~10 linhas. Benefício: elimina o `style={}`
inline em casos de tipografia e o header explicativo associado.

Quando aplicar: na próxima vez que uma tela nova for criada com
tipografia tokenizada, ou como passo isolado de polish. Migração
das telas existentes é busca-e-substitui simples.

---

## Pendências de deploy

Itens que **devem** ser feitos antes do primeiro deploy produtivo
no Vercel. Diferente das dívidas técnicas acima, estes são bloqueios
de lançamento — não podem ser empurrados pra V1.1.

### `AUTH_SECRET` no Vercel project environment variables

Antes do primeiro deploy, configurar `AUTH_SECRET` nas environment
variables do projeto `sonar` no Vercel. **Gerar fresh** com
`openssl rand -hex 32` no console local — **nunca reutilizar** o
valor de `.env.local` (esse vive na máquina do Roberto e tem
audiência diferente).

Razão da geração separada: o secret assina e verifica o cookie de
sessão do Auth.js. Compartilhar entre dev e prod significa que
sessões geradas em dev seriam válidas em prod (e vice-versa) — bom
no laboratório, péssimo em qualquer modelo de ameaça realista.

Quando rotacionar o secret em produção: invalida todas as sessões
ativas instantaneamente — comportamento intencional pra resposta a
incidentes (key compromise, employee offboarding em massa).

Documentado também em `.env.example` (seção Auth.js v5).

---

## Como usar este arquivo

Quando aparecer algo que valeria fazer mas não é prioridade nem bloqueio
(dívida técnica, refactor adiado, melhoria de UX adiada, etc.), adicione
aqui com contexto suficiente pra retomada futura.

Quando um item for resolvido, remova-o ou mova-o pra uma seção
"Resolvidos" no fim do arquivo com a data e o commit que resolveu.

---

## Resolvidos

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
