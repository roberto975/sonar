# ROADMAP.md

> Plano de desenvolvimento do Sonar até o início dos testes oficiais.
>
> Especificação funcional em `PRODUCT.md`. Decisões de privacidade em `ANONYMITY.md`. Padrões de código em `CLAUDE.md`.

---

## Marcos principais

| Data | Marco | Status |
|---|---|---|
| 12/05/2026 | Início do desenvolvimento, documentação inicial completa | ✅ |
| 18/05/2026 | Fim Sprint 0 — Fundação (Next.js + Auth + Schema) | ✅ |
| 25/05/2026 | Fim Sprint 1 — Cadastros e admin core | ✅ |
| 01/06/2026 | Fim Sprint 2 — Wizard de criação de ciclo | ✅ |
| 08/06/2026 | Fim Sprint 3 — Resposta anônima e submissão | ✅ |
| 14/06/2026 | Fim Sprint 4 — Relatórios e polimento | ✅ |
| **15/06/2026** | **Início dos testes internos com 5-10 pessoas** | ✅ |
| 22/06/2026 | Fim dos testes internos, ajustes finais | ✅ |
| 01/07/2026 | **Lançamento oficial pra Jobin (1º semestre)** | ✅ |
| 07/12/2026 | Pedido de mudanças da diretoria após o primeiro ciclo real (PRs #76–#97) | ✅ |
| 09/12/2026 | Rodada de teste das funcionalidades novas e apresentação à diretoria | ✅ |
| 14/12/2026 | Segunda rodada de pedidos da diretoria, em produção no mesmo dia (PRs #98–#106) | ✅ |
| **a definir** | **Ciclo de teste da segunda rodada (roteiro no `TODO.md`)** | 🎯 |

Margem de flexibilidade: 1-2 semanas. Roberto confirmou que o lançamento oficial pode ser adiado até ~15/07 se necessário, sem prejuízo significativo com a Jobin.

---

## Sprint 0 — Fundação (12/05 → 18/05)

### Objetivo
Projeto inicializado, arquitetura base no lugar, autenticação funcionando, schema anônimo definido.

### Entregas
- [ ] Repositório criado no GitHub (privado por enquanto, abrir antes do lançamento oficial)
- [ ] Next.js 15 inicializado com TypeScript estrito, App Router, Tailwind
- [ ] Tokens do design system extraídos do `showcase.html` para `globals.css`
- [ ] Drizzle ORM configurado, conexão com Neon (`sonar-dev`)
- [ ] Schema inicial com tabelas: `users`, `cycles`, `sections`, `questions`, `templates`, `template_questions`, `assignments`, `responses`, `pending_submissions`
- [ ] **Schema revisado lupa-a-lupa pra anonimato antes de qualquer dado real** — verificação contra `ANONYMITY.md` §3.1, §3.2
- [ ] Auth.js (NextAuth v5) com provider de credenciais (login + senha)
- [ ] Tela de login funcional
- [ ] Middleware de proteção de rotas autenticadas
- [ ] Configuração de Vercel (project `sonar`) e deploy automático
- [ ] CI básico: lint + typecheck a cada push

### Riscos
- Drift de tempo configurando Auth.js (sempre toma mais tempo que o esperado).
- Decisão de buffer (Redis vs tabela) precisa ser tomada nesta sprint pra não bloquear Sprint 3.

---

## Sprint 1 — Cadastros e admin core (19/05 → 25/05)

### Objetivo
Admin consegue cadastrar colaboradores, criar perguntas e seções, montar templates.

### Entregas
- [ ] Layout principal com sidebar admin (visível só pra `admin`)
- [ ] CRUD de colaboradores:
  - [ ] Listagem com paginação
  - [ ] Cadastro individual (modal)
  - [ ] Importação CSV
  - [ ] Edição
  - [ ] Desativação (soft delete)
- [ ] CRUD de seções (Comportamental, Técnica, etc.)
- [ ] CRUD de perguntas vinculadas a seções
- [ ] CRUD de templates com seleção de perguntas (UI com checkboxes)
- [ ] Sistema de papéis (admin / colaborador) e proteção de rotas admin

### Notas
- **Não envia e-mail no cadastro** (cadastro lazy, ver `PRODUCT.md` §3.1).
- Templates podem ser criados independente de ciclo, pra reuso futuro.

---

## Sprint 2 — Wizard de criação de ciclo (26/05 → 01/06)

### Objetivo
Admin consegue criar um ciclo completo, atribuir avaliadores e disparar e-mails.

### Entregas
- [ ] Tela 1 do wizard — dados básicos (nome, descrição, período, comentários obrigatórios?)
- [ ] Tela 2 — selecionar avaliados + toggle autoavaliação
- [ ] Tela 3 — criar/editar perguntas, seções e templates do ciclo, atribuir template a cada avaliado
- [ ] Tela 4 — atribuir respondentes (par/líder/gestor) com validação de mínimo
- [ ] Tela de revisão final
- [ ] Criação dos `assignments` em transação atômica
- [ ] Disparo de e-mails via Resend:
  - [ ] Template de e-mail unificado (mesmo conteúdo pra novos e existentes)
  - [ ] Geração de token de onboarding pra novos usuários
  - [ ] Link para `/onboarding?token=...` ou `/login` decidido server-side
- [ ] Fluxo de onboarding (`/onboarding`): preencher senha, criar usuário, login automático
- [ ] Listagem de ciclos no admin (`/admin/ciclos`)
- [ ] `docs/COMMENTS_RISK.md` finalizado e linkado no aviso de comentários obrigatórios

### Riscos
- Wizard de 4 telas com estado complexo — usar `useReducer` ou biblioteca tipo Zustand.
- Validações de mínimo precisam ser claras visualmente.

---

## Sprint 3 — Resposta anônima e submissão (02/06 → 08/06)

### Objetivo
**Coração do sistema.** Avaliador consegue responder pesquisa, submissão é tecnicamente anônima.

### Entregas
- [x] Dashboard do avaliador:
  - [x] Listagem de assignments pendentes
  - [x] Listagem de assignments concluídos
  - [x] Card de "Meu relatório" (placeholder por enquanto)
- [x] Tela `/avaliar/[assignment_id]`:
  - [x] Carrega perguntas do template correspondente
  - [x] Componente Likert 1-5 (do design system) — rótulos vêm da escala do ciclo (M0025/M0026)
  - [x] Campo de comentário opcional/obrigatório conforme config do ciclo
  - [x] Ícone de orientação ao lado do campo de comentário com modal de boas práticas + botão "Copiar prompt de normalização"
  - [x] Quando comentários são obrigatórios: banner de alerta no topo linkando pra `docs/COMMENTS_RISK.md`
- [x] Endpoint de submissão (server action `submitResponses`, não `POST /api/responses`):
  - [x] Validação de sessão **sem logar identidade**
  - [x] Inserção em `pending_submissions` (buffer)
  - [x] Marcar `assignment` como concluído
  - [x] **Logger filtrando dados sensíveis** (ver `CLAUDE.md` §7)
- [x] **Worker de shuffle**:
  - [x] Roda 1x/dia (Vercel Cron)
  - [x] Pega tudo de `pending_submissions`
  - [x] Embaralha aleatoriamente
  - [x] Grava em `responses` com UUID v4
  - [x] Limpa o buffer
  - [x] **Testes automatizados** verificando que o vínculo não pode ser reconstruído
- [x] Cron de lembretes (envia e-mail pra pendentes a cada X dias) — cadência 3 dias (M0027)

### Riscos
- **Esta é a sprint mais crítica.** Bugs aqui = vazamento de identidade. Vai ter testes extras.
- Vercel Cron tem limite de 60s no plano hobby — se o worker ficar pesado, alternar pra GitHub Actions agendado.

---

## Sprint 4 — Relatórios e polimento (09/06 → 14/06)

### Objetivo
Relatórios funcionais, geração de PDF, fluxos finalizados, segurança auditada.

### Entregas
- [x] Tela `/relatorio/[cycle_id]`:
  - [x] Verificação de mínimo de respondentes (se <2, mostra mensagem de indisponibilidade)
  - [x] Gráfico radar com médias por seção (+ tooltip, fallback de barras ≥9, filtro de bucket, composição)
  - [x] Detalhamento por seção (com regra de agrupamento de classes)
  - [x] Detalhamento por pergunta
  - [x] Lista de comentários embaralhados
- [x] Geração de PDF do relatório (`@react-pdf/renderer` — documento próprio; + exports do admin por avaliado e Excel de notas, M0033)
- [x] Tela de detalhes do ciclo pro admin (`/admin/ciclos/[id]`):
  - [x] Dashboard de acompanhamento (% concluído, sem revelar conteúdo)
  - ~~Botão "Disparar lembrete agora"~~ — **cortado por decisão de anonimato** (2026-06-10): admin nunca caracteriza quem está pendente; lembretes são só automáticos (PRODUCT.md §2.3)
  - [x] Botão "Encerrar ciclo"
- [x] Tela `/configuracoes` (alterar senha + tema) — M0032
- [ ] Landing page (`/`) — deliberadamente por último (após smoke E2E), com componentes do sistema
- [x] **Auditoria de segurança** (auditoria completa do sistema, 2026-06-11):
  - [x] Revisar todos os endpoints de submissão (e todas as actions/rotas — guards, roles, validação)
  - [x] Confirmar que nenhum log captura identidade + conteúdo (varredura completa: limpo)
  - [x] Confirmar que rate limiting está no lugar (login + onboarding, Upstash)
  - [x] Confirmar CSRF protection (server actions same-origin do Next + Auth.js; nenhuma mutação via GET)
  - [x] Verificar headers de segurança (HSTS, nosniff, frame-ancestors etc.; CSP completa com nonces = TODO pós-launch)
- [x] Endpoint `/api/audit/schema-hash` pra auditoria externa (runtime)
- [x] README do repositório + LICENSE AGPL-3.0 + gitleaks no histórico (limpo)
- [x] Revisão final de `ANONYMITY.md` com o que foi implementado de fato (trilha externa + correções da auditoria)

### Riscos
- Geração de PDF pode dar trabalho no Vercel (limite de tempo/memória).
- Polimento sempre toma mais tempo que o esperado.

---

## Pós-MVP: 15/06 → 01/07

Testes internos com 5-10 pessoas. Coletar feedback estruturado:
- Funcionalidade está correta? (bugs)
- UX está clara? (confusão, pontos de fricção)
- Confiança no anonimato — o aviso explícito sobre comentários funcionou?

Cortes possíveis caso o cronograma aperte (em ordem de prioridade de corte):
1. PDF do relatório (V1.1) — V1 só mostra em tela.
2. Detalhamento por pergunta individual (V1.1) — V1 mostra só por seção.
3. Importação CSV de colaboradores (V1.1) — V1 só cadastro manual.
4. Cron de lembretes (V1.1) — V1 só envia o e-mail inicial, admin pode disparar manualmente.

**Nunca cortar**:
- Anonimato arquitetural (Sprint 3)
- Mínimo de respondentes pra relatório (Sprint 4)
- Auditabilidade (endpoint de schema hash, código público)

---

## Tarefas paralelas (fora do código)

Estas correm em paralelo ao desenvolvimento e **não são opcionais**:

- [ ] **Sprint 0-1**: contrato Jobin × Serraggio revisado por advogado (cláusula penal anticorrupção, DPA LGPD). Crítico antes do lançamento oficial.
- [ ] **Sprint 1-2**: domínio do Sonar registrado e verificado no Resend.
- [ ] **Sprint 2-3**: definir e configurar serviço de logging externo (Better Stack ou similar) em conta separada.
- [ ] **Sprint 4**: tornar repositório público no GitHub com README, LICENSE (AGPL-3.0), `ANONYMITY.md`, e screenshots básicos.
- [ ] **Sprint 4**: preparar comunicação interna pra Jobin sobre como o ciclo vai funcionar e como o anonimato é garantido.

---

## Princípio de priorização

Quando bater dúvida entre "rápido" e "anônimo", **anônimo vence sempre**. Melhor adiar uma feature do que entregar com vazamento.

Quando bater dúvida entre "bonito" e "funcional", **funcional vence** na V1. O design system já cuida da estética base — o que importa é o fluxo funcionar.
