# TODO

> Itens que apareceram durante o desenvolvimento e não bloqueiam o roadmap.
> Cada um tem contexto suficiente pra retomada futura.

---

## Dívidas técnicas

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

### `MAX_PASSWORD_BYTES = 64` — enforce em forms na Sprint 1

`bcrypt` silenciosamente trunca plaintext a 72 bytes antes de hashear.
O wrapper `src/lib/auth/hash.ts` deliberadamente NÃO valida length
(wrapper fino, confia no caller). Quando construirmos os forms de
login + onboarding na Sprint 1, criar `MAX_PASSWORD_BYTES = 64` e
validar:

1. No input HTML: `maxLength={64}` no `<input type="password">`.
2. No Server Action: `if (password.length > MAX_PASSWORD_BYTES)`
   retorna erro idêntico ao de "credenciais inválidas" — antes de
   chamar `hash()` ou `verify()`.

Por que 64 e não 72: a contagem do bcrypt é em bytes UTF-8, não em
chars. Um char latin é 1 byte; um emoji pode ser 4. 64 chars latin =
64 bytes; 64 chars com alguns multi-byte ainda cabe abaixo de 72.
Margem segura.

Localização sugerida da constante: `src/lib/auth/constants.ts` quando
houver mais constantes shared, ou inline no módulo de form. Decidir
quando construir.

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
preview deploys; nenhum dado real de funcionário em produção ainda).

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

### Plano B para Credentials + `session: { strategy: "database" }` em NextAuth v5

NextAuth v5 historicamente rejeitou Credentials com database sessions
("Credentials provider does not support database sessions"). Beta 31
PODE ter aliviado essa restrição, mas só temos certeza testando em
runtime. `src/auth.ts` deixa `session: { strategy: "database" }` por
enquanto.

Se quebrar quando `/login` rodar pela primeira vez (passo 7 da
Sprint 0):

1. Trocar pra `session: { strategy: "jwt" }` em `src/auth.ts`.
2. Callback `jwt`: enriquecer o token com `userId`, `role`,
   `companyId` lidos do retorno do `authorize()` (que vem do
   `find_user_for_login`).
3. Callback `session`: copiar esses campos do token pro
   `session.user`, pra que `getCompanyContext()` (passo 4) consiga
   ler diretamente sem ida ao banco.
4. Setar `jwt.maxAge: 60 * 60` (1h). Perde revogação instantânea
   (não dá pra `DELETE FROM sessions WHERE user_id = X` invalidar
   imediatamente), mas o TTL curto limita o blast radius.
   Logout no app remove o cookie no cliente; a sessão persiste no
   token até expirar.
5. Atualizar CLAUDE.md §3 (stack) refletindo a estratégia adotada.

Vai estourar no passo 7 se quebrar; Plano B preparado.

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
Se algum fluxo inesperado os invocar, decidir caso a caso: pode
virar M0010 com mais funções `SECURITY DEFINER`, ou pode ser que o
adapter nunca chame essas funções em fluxos que a gente usa.

Entrada permanece aqui pós-resolução como registro da decisão
arquitetural: hoje são DUAS funções `SECURITY DEFINER`. Uma terceira
aparecer exige discussão arquitetural explícita
(CLAUDE.md §7, atualizada no mesmo commit da M0009).

### Middleware roda em Node runtime — revisitar quando/se migrar pra JWT

`src/middleware.ts` declara `export const runtime = "nodejs"`. Razão:
o `auth()` no middleware resolve a sessão chamando
`adapter.getSessionAndUser`, que vai por `dbPublic`. `src/db/index.ts`
importa `ws` (Node-only) pra polyfillar o WebSocket do Neon
serverless Pool — esse import não bunda em Edge runtime.

Trade-off aceito: cold start mais pesado e perda de geo-distribuição
do middleware. Pra um SaaS B2B com tráfego previsível como o Sonar,
isso é irrelevante; pra um produto público de alto volume seria caro.

Quando revisitar: se migrarmos pra JWT session strategy (entrada
"Plano B para Credentials + database session" acima), o adapter call
desaparece, a dependência de WS some, e este arquivo pode voltar a
rodar em Edge (default). Custo de revisitar: 1 linha removida +
re-deploy.

Não é dívida prioritária — funciona como está. Anota só pra não
esquecer que a escolha de runtime é consequência da escolha de
session strategy, não preferência independente.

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
