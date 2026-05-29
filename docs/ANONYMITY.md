# ANONYMITY.md

> Este documento descreve, em linguagem clara, como o Sonar trata anonimato: o que garantimos, como garantimos, e — **importante** — o que não conseguimos garantir.
>
> Se você é um colaborador convidado a participar de uma avaliação no Sonar, leia esta página antes de responder. Se você é um administrador implantando o Sonar na sua empresa, leia esta página antes de comunicar a política aos seus colaboradores.

---

## 1. O princípio

**Anonimato técnico absoluto não existe.** Qualquer plataforma — paga ou não, aberta ou fechada — depende de operadores humanos com algum nível de acesso. O Sonar é honesto sobre isso.

O que oferecemos é **anonimato auditável**: a arquitetura do sistema é desenhada pra que vincular uma resposta ao respondente exija esforço técnico deliberado, deixe rastro, e seja contratualmente proibido sob cláusula penal. E todo o código pode ser inspecionado por qualquer pessoa.

Essa combinação — arquitetura + contrato + auditabilidade pública — é mais forte do que qualquer promessa de fornecedor que diga "100% anônimo".

---

## 2. O modelo de confiança

O Sonar é desenvolvido e operado pela **Serraggio Consultoria e Serviços Ltda**, uma entidade jurídica separada da empresa que contrata o serviço.

| Parte | O que ela vê |
|---|---|
| **Empresa contratante** (ex.: Jobin) | Apenas relatórios agregados, sem identificação de respondentes. Não tem acesso ao banco de dados. |
| **Avaliado** | Apenas seu próprio relatório agregado, com classes agrupadas quando necessário pra preservar anonimato. |
| **Avaliador** | Apenas as próprias respostas que enviou. Não vê respostas de outros. |
| **Serraggio (operadora)** | Acesso técnico à infraestrutura. Sob contrato com cláusula penal anticorrupção que pune financeiramente qualquer pedido de quebra de anonimato. |

A empresa contratante **não pode pedir à Serraggio** que quebre o anonimato — o contrato proíbe explicitamente e prevê multa.

---

## 3. Como o anonimato é arquitetado

### 3.1 Separação física no banco de dados

O ciclo de avaliação envolve **cinco** famílias de tabelas com responsabilidades distintas e disjuntas:

- **`cycle_assignments`**: registra quem deve avaliar quem (`evaluator_id`, `evaluatee_id`, `template_id` apontando pro snapshot do template do avaliado), o papel real configurado pelo admin (`evaluator_role`, **slug único** — sem "original/effective"; a regra de agrupamento é aplicada pelo worker em tempo de shuffle, ver §3.5/§3.10), e o status de conclusão (`is_completed`, único bit de "respondeu sim/não"). Esta tabela **tem identidade**, mas **não tem respostas**, e **não tem progresso parcial** (sem coluna de "última pergunta", sem `created_at` de submissão).
- **`pending_submissions`** (buffer): respostas recém-submetidas, antes do shuffle. Campos: `evaluatee_id`, `cycle_id`, `question_snapshot_id`, `evaluator_role` (slug real), `score`, `comment`. **Sem `evaluator_id`, sem `assignment_id`, sem timestamp preciso.** Vive no mesmo banco (Neon) que `responses`, mas é apenas zona temporária; o cron diário (§3.10) lê, embaralha, aplica cascata, e limpa. Acesso é auditado por logs externos (§3.11). Ver §3.3 pra justificativa de Postgres e não Redis.
- **`responses`**: registro permanente. Notas e comentários por pergunta, com o papel **pós-cascata** do avaliador (peer/leader/manager/customizada/`'general'`/`'self'`), mas **nunca** com `evaluator_id` nem `assignment_id`. `inserted_at_day` é `DATE` (não timestamp) — só data, sem hora/minuto/segundo (ordem dentro do dia é embaralhada pelo worker e perdida ao gravar). Esta tabela **tem respostas, mas não tem identidade**.
- **`response_final_comments`**: comentários finais (um por respondente, sobre o avaliado em geral). Mesmo tratamento de anonimato — sem identidade, apenas `cycle_id`, `evaluatee_id`, `evaluator_role` pós-cascata, `comment`, `inserted_at_day`.
- **`cycle_snapshot_*`** (`_sections` / `_questions` / `_templates` / `_template_sections` / `_section_questions`): cópias imutáveis das perguntas/seções/templates congeladas quando o ciclo vira `active`. Responses apontam pra `cycle_snapshot_questions.id` (não `questions.id`) — mesmo se admin renomear a pergunta no pool, a resposta histórica mantém o texto original. Imutabilidade por trigger READ ONLY. Ver §3.12.

As cinco famílias **não compartilham nenhuma chave** que permita reconstruir o vínculo resposta → respondente. `cycle_assignments` diz "X respondeu sim/não"; `responses`/`response_final_comments` dizem "alguém de papel pós-cascata Y respondeu isto sobre Z" — nenhuma chave em comum cruza os dois lados.

### 3.2 IDs não-sequenciais

Todos os IDs de `responses` são **UUID v4** (aleatórios), não inteiros sequenciais. Isso impede reconstruir a ordem de inserção e correlacionar com a ordem de conclusão dos assignments.

### 3.3 Buffer com embaralhamento no Postgres (`pending_submissions`)

Quando um avaliador submete suas respostas, elas **não vão direto pra `responses`**. O fluxo é:

1. As respostas (notas + comentários por pergunta + comentário final) vão pra `pending_submissions` no Postgres (Neon, mesmo banco das tabelas de avaliação). O schema dessa tabela **não carrega `evaluator_id` nem `assignment_id` nem timestamp preciso** (ver §3.1).
2. O `cycle_assignment` correspondente é marcado como concluído imediatamente — `is_completed = true`, único bit (sem progresso parcial). Atualiza o dashboard do avaliador.
3. **Uma vez por dia, à meia-noite Brasil** (03:00 UTC), um worker pega tudo de `pending_submissions`, **embaralha aleatoriamente** a ordem (Fisher-Yates), **aplica a regra de cascata** (§3.5) gravando `evaluator_role` pós-cascata, grava em batch em `responses` (com `inserted_at_day = NOW()::date`) + `response_final_comments`, e **limpa** `pending_submissions` (DELETE all) — tudo em **uma única transação ACID**.

Resultado: mesmo que alguém tente correlacionar timestamps em `responses`, **não há correlação a explorar** — várias submissões entram juntas, fora da ordem original, sem qualquer hora/minuto/segundo (`inserted_at_day` é `DATE`, não `timestamp`).

**Por que `pending_submissions` no Postgres e não em Redis** (mudança do design original):

- **Transação ACID atômica.** Submit grava N rows em `pending_submissions` + marca `cycle_assignments.is_completed = true` numa única transação no mesmo banco. Com Redis + Postgres, isso seria dois sistemas independentes — se um sucesso e outro falha, fica estado inconsistente (assignment marcado como concluído mas respostas perdidas, ou vice-versa). No mesmo banco, isso é impossível por construção.
- **Auditabilidade via SQL.** Toda query em `pending_submissions` é uma query SQL no Postgres, logada pelos mecanismos do banco. Logs externos (§3.11) capturam isso sem precisar interceptar dois sistemas distintos. Em Redis seria preciso instrumentar separado, com risco de gap entre os logs.
- **Menos infra, menos custo de operação.** Uma dependência a menos (Upstash) é uma conta a menos, uma chave de API a menos pra rotacionar, uma superfície a menos pra hardening. Em V1 com baixo volume, Postgres é mais que suficiente.
- **Segregação por privilégio de role, não por sistema.** O `pending_submissions` tem RLS (`sonar_app` só `INSERT/SELECT` mediante session vars; sem `UPDATE`/`DELETE` exceto pelo worker via role privilegiado). A "separação física" é dada pelo modelo de privilégios + logs externos auditáveis, não pela tecnologia subjacente.

**TTL natural:** `pending_submissions` vive no máximo ~24h (até o próximo cron). Após o shuffle, é limpa. Atacante tem janela curta pra explorar — não acumula histórico atacável (ver §3.11).

### 3.4 Comentários textuais

O Sonar suporta dois tipos de comentário (por pergunta e final — ver `PRODUCT.md §3.5`), configurados por ciclo. Ambos recebem o mesmo tratamento de anonimato:

- Armazenados em `responses.comment_per_question` (por pergunta) ou `response_final_comments.comment` (final), **sem vínculo com `evaluator_id`**.
- Embaralhados pelo worker antes de gravar (junto com as notas).
- Quando exibidos no relatório, são embaralhados novamente, eliminando ordem de submissão como vetor de identificação.
- A regra de agrupamento de classes (§3.5) se aplica também aos comentários — quando uma classe é agregada, seus comentários entram no bloco "Feedback geral" do relatório.

**Limites desta proteção**: ver §5.

### 3.5 Mínimo de respondentes e regra de agrupamento de classes

**Mínimo absoluto pra liberar relatório**: 2 respondentes não-self totais (somando todas as categorias `peer`/`leader`/`manager` + customizadas). Abaixo disso, o relatório **não é gerado** — o avaliado vê uma mensagem clara explicando que o ciclo não teve respondentes suficientes pra preservar anonimato.

**Pra mostrar uma categoria separada no relatório**: **≥3 respondentes nela**. Categorias com <3 são absorvidas via **cascata híbrida** numa categoria vizinha populosa (na hierarquia de `evaluator_role_categories`, ver `PRODUCT.md` §1 "Hierarquia de papéis"), preservando a resposta sem revelar cardinalidade do outlier.

A regra é aplicada **pelo worker em tempo de shuffle** (cron diário, §3.10), gravando `evaluator_role` pós-cascata direto em `responses.evaluator_role`. Não há campo "effective" congelado em `cycle_assignments` — single source of truth é o conteúdo de `responses`.

**Por que ≥3 (e não ≥2 como o design anterior)**: ≥2 era proteção fraca — em "5 pares + 5 líderes + 2 gestores", os 2 gestores apareciam separados, e basta o avaliado saber que existem só ~2 pessoas no papel de gestor pra inferir as identidades. ≥3 fecha esse vão. O custo é maior pressão pra empresa garantir massa em cada categoria; pra mitigar, usamos cascata em vez de descartar respostas.

**Por que cascata híbrida (e não "vai pra Geral" direto)**: 1 gestor entre 5 líderes é semanticamente mais próximo do bloco "Líderes" do que de um bloco genérico "Geral". Cascata absorvendo no vizinho com mais respondentes (a) minimiza descarte de respostas e (b) minimiza distorção semântica. O custo é regra mais elaborada — documentada aqui.

**Algoritmo (worker aplica por avaliado):**

```
Para cada avaliado, ao processar pending_submissions:
  counts        = contagem por evaluator_role no buffer
  hierarchies   = lookup de hierarchy_level via evaluator_role_categories

  # Self é exceção estrutural, sempre separado
  Se 'self' em counts:
    bucket['self'] = counts['self']

  strong = roles não-self com count >= 3
  weak   = roles não-self com 0 < count < 3

  Para cada role em strong:
    bucket[role] = counts[role]

  Enquanto existir role em weak ainda não processado:
    vizinhos = roles em (strong ∪ weak ainda não processados)
               com hierarchy_level adjacente a role
               (próximo maior E próximo menor que existam no buffer),
               excluindo 'self' (exempt) e excluindo o próprio role.

    Se vizinhos vazio:
      bucket['general'] += counts[role]            # fallback Geral
    Senão:
      # Escolhe vizinho com MAIS respondentes;
      # empate em count → menor hierarchy_level (mais "comum").
      alvo = vizinhos ordenados desc por (count, -hierarchy_level)[0]
      bucket[alvo] += counts[role]
      # Se alvo era weak e o agregado ainda <3, próxima iteração
      # processa o alvo, podendo cascatear de novo (cadeia).

    Marca role como processado.

  # Nome do bucket combinado: receptor + absorvidos, unidos por " + ",
  # ordenados por hierarchy_level ascendente (mais "comum" primeiro).
  # Exemplos:
  #   Líderes(5) + 1 Gestor    → "Líderes + Gestores (6)"
  #   Pares(2) + 1 Líder       → "Pares + Líderes (3)" (pares receptor
  #                              por count; rótulo segue hierarchy_level:
  #                              pares < líderes).
  # Bucket Geral: rótulo "Geral (X + Y + ...)" listando as categorias
  # que caíram nele, mesma ordenação por hierarchy_level.

  # Renderização final:
  # - bucket['self']           : sempre.
  # - bucket[role_não-self]    : se count >= 3.
  # - bucket['general']        : se count >= 2; senão omitido
  #                              (respostas silenciosamente descartadas
  #                              — privacy > completude).
```

**Cenários ilustrativos:**

| Cenário | Composição | Resultado no relatório |
|---|---|---|
| **α** | 5 pares + 5 líderes + 1 gestor + self | 1 gestor cascateia em líderes (único vizinho não-self com mais respondentes). → **Self / Pares (5) / Líderes + Gestores (6)** |
| **β** | 1 par + 5 líderes + 5 gestores + self | Par só tem líder como vizinho não-self (self é exempt). → **Self / Pares + Líderes (6) / Gestores (5)** |
| **γ** | 2 pares + 1 líder + 5 gestores + self | Par(2) cascateia em líder(1) → 3 juntos; pares=2 vs líder=1, maior count = pares (receptor) → **Self / Pares + Líderes (3) / Gestores (5)** |
| **δ** | 1 par + 1 líder + 1 gestor + self | Todos weak. Cadeia par→líder=2; segue líder→gestor=3. Tied counts (todos 1), menor `hierarchy_level` ganha o receptor → **Self / Pares + Líderes + Gestores (3)** |
| **ε** | 5 pares + 5 líderes + 5 gestores + self | Todos ≥3, sem cascata. → **Self / Pares (5) / Líderes (5) / Gestores (5)** |
| **ζ** | 1 par + self apenas | Par(1) sem vizinhos não-self → Geral=1 (omitido, <2). Total não-self=1 — abaixo do mínimo. → **Relatório não gerado**, badge "Aguardando avaliações adicionais". |

**Edge cases adicionais:**

- **Empate em `hierarchy_level`** (ex.: empresa cadastrou "Líder técnico" e "Líder de pessoas" ambos level=10): ambas ≥3 → ambas separadas; uma <3 + outra ≥3 → a fraca absorve na forte **dentro do mesmo nível** antes de cascatar pra outro; ambas <3 → somam entre si; se total ≥3, vira **um** bucket com o `display_name` da que tem mais respondentes (empate em count → menor `hierarchy_level`).
- **Nome do bucket após cascata: transparência de composição.** O bucket exibido lista **todas** as categorias que compõem o pool (receptora + absorvidas), unidas por " + " e ordenadas por `hierarchy_level` ascendente. Exemplo: 5 líderes + 1 gestor → "Líderes + Gestores (6)". Para o bucket Geral, mesma regra: "Geral (Pares + Líderes)". Racional: a cascata agrega respostas em um único score que **não** pode ser desempacotado em "o que cada categoria disse" — o respondente único continua impossível de identificar nas respostas pooled. O que o rótulo combinado revela é a *composição do pool* (metadado), não as *respostas* (dado). Esconder a composição enganaria o avaliado sobre a origem do feedback ("80% por Pares" sugere que só pares avaliaram quando na verdade um líder também avaliou) — honestidade sobre a fonte do feedback > esconder cardinalidade quando a resposta individual já está protegida pela agregação. A cardinalidade do outlier pode ser inferida em alguns casos (ex.: receptor strong tinha ≥3, bucket final tem 4 → 1 absorvido), mas isso não viabiliza desanônimização. **Emenda em 2026-05-28**: a versão anterior desta regra ocultava categorias absorvidas; foi revertida porque o ganho marginal em privacidade de cardinalidade não compensava o custo em transparência semântica pro avaliado.
- **`self` é exempt nas duas pontas.** Nunca cascata (1 respondente, mas estruturalmente único e sabido) e **nunca é destino** de absorção (uma categoria fraca não vira "Autoavaliação" ao cascatear). Em termos do algoritmo: `self` é removido tanto da lista de vizinhos quanto de candidatos a receber.
- **"Geral" como bucket sintético.** Valor literal `'general'` em `responses.evaluator_role`, sem row correspondente em `evaluator_role_categories`. UI hardcoda o `display_name` "Geral" pra esse slug.

Esta regra é **codificada e fixa** — não é configurável pelo administrador.

### 3.6 Transparência da regra de agrupamento durante a configuração

Pra não esconder a regra do admin que cria o ciclo, a UI mostra em tempo real, na Tela 4 do wizard de criação, uma **simulação da cascata** baseada nas atribuições configuradas:

- Cada categoria que **será absorvida** (por ter <3 respondentes) recebe borda amarela e mostra o destino da cascata: "1 gestor → será agregado em **Líderes**" (com seta visual).
- Categorias que cairiam em "Geral" (sem vizinho não-self) mostram borda laranja: "1 par → agregado em **Geral**" + aviso "se Geral ficar <2, será omitido do relatório".
- Categorias que terão ≥3 respondentes ficam neutras (sem destaque).
- O admin pode (a) ignorar e prosseguir, (b) adicionar mais respondentes pra evitar absorção, (c) remover respondentes singulares e simplificar o ciclo.

Isso transforma uma regra escondida no backend em decisão consciente do admin. Coerente com a filosofia do projeto: anonimato auditável é também *transparente sobre como funciona*. A simulação reproduz o algoritmo exato que o worker rodará (§3.5) — mesmo código compartilhado entre wizard e worker.

### 3.7 Logging mínimo em rotas sensíveis

- Rotas de submissão de resposta **nunca** registram nos logs a identidade do respondente em conjunto com o conteúdo da resposta.
- Logger central filtra automaticamente esses dados.
- Logs externos (enviados pra serviço de terceiros, em conta isolada) registram apenas eventos administrativos e tentativas de acesso.

### 3.8 Isolamento entre empresas (multi-tenancy)

O Sonar hospeda múltiplas empresas no mesmo deploy. Isolamento entre elas é tratado em duas camadas:

- **Aplicação**: helper `getCompanyContext()` em `src/lib/auth/context.ts` lê a sessão autenticada e devolve `{ companyId, userId, role }`. Toda rota autenticada acessa o banco através de `withTenant(ctx, fn)`, que abre uma transação Postgres e executa `SET LOCAL` das variáveis de sessão (`app.current_company_id` e `app.current_user_role`) antes de qualquer query. Fora de `withTenant` não há acesso a tabelas tenant-scoped.
- **Banco**: Row-Level Security (RLS) ativado em todas as tabelas tenant-scoped. As policies casam `company_id` com `current_setting('app.current_company_id', true)` em modo fail-closed — se a variável não foi setada, a comparação retorna NULL e a query devolve zero linhas em vez de erro.

Defesa em profundidade: o helper protege contra esquecimento (você não recebe o `tx` sem ter chamado `withTenant`); a RLS protege contra erros que escapam do code review (qualquer query a tabela tenant-scoped sem `SET LOCAL` em vigor retorna vazio).

`super_admin` (Serraggio) opera transversal — pode acessar dados de qualquer empresa pra suporte/investigação. Implementação: a transação **não seta** `app.current_company_id`, apenas `app.current_user_role = 'super_admin'`; as policies casam o role como bypass. Acesso de super_admin é registrado em logs externos.

Detalhes de implementação (driver, sanitização, fail-closed, separação de rotas públicas) ficam em §3.8.1.

#### 3.8.1 Implementação técnica do isolamento

Esta subseção documenta as escolhas de implementação que tornam o isolamento descrito acima honesto. São decisões pequenas com efeito grande, todas auditáveis no código aberto.

**Driver: WebSocket Pool**

A conexão com o Postgres é via `Pool` do `@neondatabase/serverless` sobre WebSocket, não HTTP request-per-query. Motivo: `SET LOCAL` precisa de uma transação Postgres real pra escopar a variável de sessão, e isso é natural com Pool (`db.transaction(...)`) e indireto com HTTP (toda query precisaria virar uma transação batched explícita). Pool abre transação, seta as variáveis, roda queries, commita.

**`FORCE ROW LEVEL SECURITY`**

`ENABLE ROW LEVEL SECURITY` no Postgres ativa policies, mas **não as aplica ao role dono da tabela**. Como a aplicação conecta com o role dono via `DATABASE_URL`, sem providência adicional, as policies ficam inertes — toda query bypassa.

Cada tabela com policies recebe também:

```sql
ALTER TABLE <tabela> FORCE ROW LEVEL SECURITY;
```

`FORCE` aplica policies inclusive pro role dono. Sem isso, toda a defesa em profundidade descrita acima é só configuração: existe no banco, mas não atua na conexão real.

Foi exatamente isso que o teste de RLS em `scripts/check-db.mjs` pegou ao ser introduzido — o que valida a postura do projeto: configuração sem teste é teatro.

**Separação de roles**

`FORCE ROW LEVEL SECURITY` aplica policies ao role dono da tabela — mas só se esse role não tiver `BYPASSRLS`. No Neon, o role default `neondb_owner` tem `rolbypassrls = true` na plataforma, e o cliente **não pode revogar** esse atributo (`ALTER ROLE neondb_owner NOBYPASSRLS` retorna `permission denied`). Mesmo com `ENABLE + FORCE`, queries que conectam como `neondb_owner` continuam ignorando as policies.

A defesa é estrutural: a aplicação conecta como um role separado, `sonar_app`, criado sem `BYPASSRLS`. Migrations e ferramentas administrativas continuam usando `neondb_owner` via `DATABASE_URL_UNPOOLED` (DDL não passa por RLS). Runtime da aplicação usa `sonar_app` via `DATABASE_URL`.

Detalhes que importam:

- **Criação do role**: pelo SQL Editor do Neon, com `CREATE ROLE sonar_app LOGIN PASSWORD '...';`. **NÃO pela UI do Neon** — a UI cria roles que herdam de `neon_superuser`, que traz `BYPASSRLS` embutido (pegadinha sutil que invalida tudo). É a única peça operacional do setup que sai do código; documentada também em `.env.example`.
- **Privilégios**: `sonar_app` recebe `SELECT/INSERT/UPDATE/DELETE` nas tabelas via migration 0003, mais `EXECUTE` nas funções e `USAGE` no schema. Sem DDL, sem `CREATEROLE`, sem `CREATEDB`.
- **`PUBLIC` revogado**: o privilégio default que Postgres dá a todos os roles no schema `public` é removido na 0003 (`REVOKE ALL ON SCHEMA public FROM PUBLIC`, etc.). Roles criados por engano no futuro não herdam acesso.
- **`ALTER DEFAULT PRIVILEGES`**: GRANTs implícitos pra `sonar_app` em tabelas/funções futuras criadas pelo `neondb_owner`. Rede de segurança — `GRANT` explícito por tabela continua sendo regra nas migrations seguintes (CLAUDE.md §7).

Verificação automática: o 5º check de `scripts/check-db.mjs` confirma que a conexão da app (via `DATABASE_URL`) está com `rolbypassrls = false`. Erro de setup vira erro vermelho.

**RLS recursiva via subqueries**

Algumas tabelas (`questions`, `template_questions`, `onboarding_tokens`) derivam company scope via subquery em tabelas parent (`sections`, `templates`, `users`). Como essas tabelas parent também têm RLS habilitada, a `EXISTS` na subquery é ela própria filtrada pela RLS — isolamento se aplica recursivamente.

Consequência prática: mesmo se uma policy de subquery fosse escrita errado, a defesa de tenant ainda valeria pela RLS da tabela-pai. Propriedade emergente da arquitetura, não característica deliberada de cada policy individual — mas vale registrar porque é o tipo de coisa que auditor lendo policies isoladamente nunca veria.

**`SET LOCAL`, nunca `SET`**

O Pool **reutiliza conexões**. `SET` (sem `LOCAL`) persiste a variável na conexão depois do commit — o próximo request, possivelmente de outro tenant, herda. Vazamento clássico. `SET LOCAL` escopa à transação atual; ao commit/rollback, Postgres limpa.

Isso é não-negociável. Code review de qualquer mudança em `src/db/` checa que SET é LOCAL.

**Sanitização via `set_config()`**

`SET LOCAL` em si **não aceita parameter binding** — toda implementação que use `SET LOCAL name = '${value}'` precisa sanitizar `value` antes de interpolar, e a segurança vira função da disciplina de validação. Em vez disso, o `withTenant` escreve as variáveis via `set_config(name, value, is_local=true)`, que é funcionalmente idêntico a `SET LOCAL` (`is_local=true` escopa à transação atual e libera no commit/rollback) mas é uma função SQL normal — aceita parâmetros nativamente pelo prepared statement.

Resultado: o valor de `app.current_company_id` e `app.current_user_role` flui pelo protocolo de binding do driver, nunca pelo SQL textual. SQL injection nesse ponto é **estruturalmente impossível**, não apenas "validado antes".

A validação de UUID v4 (`company_id`) e do enum (`role`) continua no código de `withTenant`, mas agora como **sanity check** contra bugs de aplicação (ex.: `ctx` corrompido vindo do decode da sessão), **não** como barreira de injeção. Auditor lendo `set_config(name, ${value}, true)` lê e passa; lendo `sql.raw('SET LOCAL ... ${value}')` para e precisa rastrear a validação acima.

**`current_setting(..., true)` — fail-closed**

As policies de RLS usam `current_setting('app.current_company_id', true)`. O segundo argumento `true` significa "se a variável não foi setada, retorne NULL em vez de levantar erro". Combinado com a comparação `=`, isso é **fail-closed**: NULL = qualquer coisa retorna falso, então a policy filtra tudo.

Resultado prático: se alguém esquece de chamar `withTenant`, a query a tabela tenant-scoped retorna **zero linhas** — loud o suficiente pra ser notado em desenvolvimento (a tela quebra), silencioso o suficiente pra não vazar metadata pra um atacante em produção (não revela existência ou estrutura).

**super_admin via ausência**

A policy de cada tabela tem a forma:

```sql
USING (
  current_setting('app.current_user_role', true) = 'super_admin'
  OR company_id::text = current_setting('app.current_company_id', true)
)
```

Pra super_admin, o helper seta **apenas** `app.current_user_role`, não `app.current_company_id`. A primeira disjunção do USING é satisfeita, acesso passa. Nenhum valor mágico (`'*'`, `null`, sentinela qualquer) precisa de tratamento especial no código aplicação ou em policies subsequentes — a ausência é o sinal.

**Exceção: tabela `sessions` sem RLS**

Diferente das outras tabelas tenant-scoped, `sessions` (introduzida em migration 0008 pra suportar o database session strategy do Auth.js) **não tem RLS habilitada**. Razão estrutural: o `session_token` é uma string de alta entropia (gerada pelo Auth.js a cada login) e é, ele próprio, o segredo de autorização da sessão. Quem possui o token tem direito à sessão correspondente; não existe "isolamento por empresa" que faça sentido aplicar à tabela, porque sessões pertencem a usuários individuais e o lookup é por token, não por empresa.

Aplicação faz lookup direto via `sonar_app` (que recebe `GRANT SELECT, INSERT, UPDATE, DELETE` na tabela). Auth.js gerencia ciclo de vida — criação no login, leitura por request, expiração automática via `expires`, revogação via `DELETE` na rota de logout (ou via job de cleanup de sessões expiradas, planejado pra Sprint 4).

Tabelas relacionadas do adapter (`accounts`, `verification_tokens`) também ficam sem RLS — não são usadas em V1 (sem OAuth, sem email verification) e existem apenas pra satisfazer a forma esperada pelo `@auth/drizzle-adapter`. Se essas features forem adicionadas no futuro, a decisão de RLS é separada e fica documentada na migration correspondente.

Auditor pode confirmar a ausência de RLS em `sessions` (e nas duas adapter-required) via consulta direta: `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('sessions', 'accounts', 'verification_tokens')` — esperado `relrowsecurity = false` nas três. Toda outra tabela com `company_id` (direto ou via parent) deve retornar `true`.

**Rotas sem tenant**

Rotas pré-autenticação (`/login`, `/onboarding?token=...`) e rotas de auditoria pública (`/audit/schema-hash`) não têm contexto de tenant. Elas usam um cliente separado `dbPublic` exportado de `src/db/index.ts`, documentado por comentário-âncora deixando explícito que **não tem acesso direto a tabelas com RLS habilitada** — pelo mecanismo fail-closed acima, qualquer `SELECT` direto retorna vazio.

Quando uma dessas rotas precisa de fato ler dado em tabela RLS-protegida — o caso óbvio é o login, que precisa achar o usuário pelo email *antes* de saber a qual empresa ele pertence — o acesso passa por uma função `SECURITY DEFINER` específica e estreita. `dbPublic` por si só nunca lê dado tenant-scoped; toda exceção é nomeada, restrita em campos retornados, e auditável. A próxima subseção documenta a única exceção desse tipo prevista em V1.

**Login: bypass controlado via `SECURITY DEFINER`**

O login é a única exceção arquitetural ao padrão "tudo passa por `withTenant`". Razão: pré-autenticação, a aplicação só tem o email fornecido pelo usuário — não sabe ainda a qual empresa ele pertence, portanto não pode setar `app.current_company_id` antes da query. Não setar nada deixa as policies em fail-closed e o login falha por "usuário não encontrado" mesmo pra credenciais válidas.

A saída é a função `find_user_for_login(p_email text)`, criada em migration 0007. Marcada como `SECURITY DEFINER`, roda com privilégios do dono da tabela `users` (`neondb_owner`, que tem `BYPASSRLS`) e portanto bypassa as policies. Característica importante: a função é uma **porta**, não uma janela. Ela:

- Aceita apenas o email como argumento, sem flexibilidade.
- Filtra rigorosamente por email (com parameter binding na invocação).
- Retorna **apenas** os campos necessários pra autenticação e decisão de redirecionamento: `id`, `password_hash`, `role`, `company_id`, `user_is_active`, `company_is_active` (esse último pra implementar PRODUCT.md §3.8 — admin bloqueado quando empresa suspensa, member sempre passa).
- Não expõe outros campos de `users` nem permite query arbitrária.
- Adiciona `SET search_path = public` como defesa contra schema-shadowing attacks (atacante criando uma tabela `users` em schema arbitrário pra interceptar o lookup).

A função sempre retorna **exatamente uma linha**, mesmo quando o email não existe — propriedade necessária pra estratégia de timing-side-channel descrita na próxima subseção.

Reforço: essa é a **primeira de quatro** portas de bypass de RLS previstas em V1, todas estritamente no núcleo de autenticação. A segunda (`find_session_user`) cobre a hidratação de sessão; a terceira (`consume_onboarding_token`, M0010, corrigida na M0012) consome o token e ativa a conta; a quarta (`create_onboarding_token`, M0012) emite o token — todas descritas abaixo. Toda outra rota autenticada passa por `withTenant`. As quatro estão documentadas e justificadas aqui; uma **quinta** `SECURITY DEFINER` aparecer no código exige discussão arquitetural explícita **antes** do commit (CLAUDE.md §7) — não pode ser commit casual. Cada porta dessas ignora RLS; quanto menos portas, mais o sistema é auditável.

**Hidratação de sessão: segunda porta `SECURITY DEFINER`**

Depois do login, cada request autenticado precisa resolver o cookie de sessão pra saber quem é o user e qual é a empresa dele. O `DrizzleAdapter` do Auth.js faz isso via `getSessionAndUser(token)`, que internamente é um `SELECT FROM sessions INNER JOIN users WHERE session_token = $1`. Esse JOIN tem o mesmo problema do login: antes de descobrir o user, a aplicação não tem como setar `app.current_company_id` — e sem ele, a RLS em `users` derruba o JOIN pra zero linhas. Sem mitigação, hidratação devolve `null`, middleware/layouts tratam todo request como anônimo, e a aplicação fica em loop de "não autenticado" mesmo com sessão válida.

A saída é a função `find_session_user(p_session_token text)`, criada na migration 0009. Marcada como `SECURITY DEFINER`, mesmas características da porta de login:

- Aceita apenas o session_token como argumento, sem flexibilidade.
- Filtra rigorosamente por token (parameter binding na invocação).
- Retorna **apenas** os campos necessários pra montar `session.user` no Auth.js + popular `getCompanyContext()` em seguida: `session_token`, `expires`, `user_id`, `user_email`, `user_name`, `user_role`, `user_company_id`, `user_is_active`. **Não retorna** `password_hash`, `created_at`, `updated_at` — esses não fazem parte do ciclo de hidratação, e mantê-los fora da função é parte do princípio "porta, não janela".
- `INNER JOIN` (não LEFT JOIN): uma sessão cujo `user_id` não casa em `users` é estado corrompido. `sessions.user_id` tem `ON DELETE CASCADE`, então essa situação não deveria existir; retornar zero linhas nela é o comportamento correto.
- Adiciona `SET search_path = public` pela mesma razão da função de login.

Diferença importante em relação ao login: **não há defesa de timing-side-channel aqui**. O input do login (email) é guessable e enumeração é o vetor a defender; o input da hidratação é um session token de 32 bytes random gerado pelo Auth.js a cada login. Um atacante com capacidade de enumerar session tokens já venceu por outras vias; timing diferencial nesse lookup não é ameaça meaningful. Por isso `find_session_user` não tem fake row, não tem COALESCE, não tem return-1-always — é um lookup direto que retorna 0 ou 1 linha conforme a realidade do banco.

Contrato com a app (espelha M0007 e está documentado no `COMMENT ON FUNCTION`):

1. A app **não** filtra `expires` no SQL. NextAuth core verifica expiração no lado consumidor, e o adapter precisa ver a linha pra deletar nos paths de refresh/cleanup.
2. A app **não** ramifica em `user_is_active` dentro do adapter. Quem decide o que fazer com um user inativo é o middleware (Sprint 0 passo 5) — manter a política num lugar só evita decisões duplicadas.

Implementação cliente: `src/auth.ts` substitui o `DrizzleAdapter` padrão por um wrapper que delega tudo pro adapter original **exceto** `getSessionAndUser`, que é redirecionado pra `find_session_user`. Outros métodos do adapter (`getUserByEmail`, `getUserByAccount`) continuam batendo em `dbPublic` direto; em V1 não são exercitados (sem OAuth, sem email verification), e se algum fluxo inesperado os invocar a RLS bloqueia e a falha fica loud — sinal pra decidir, não silêncio que vaza.

**Status atual em V1: standby.** O NextAuth v5 beta 31 rejeita a combinação `Credentials provider + session.strategy = "database"` com `UnsupportedStrategy` (descoberto no smoke test do passo 7 da Sprint 0, 13/05/2026). Em vez de implementar o workaround de "JWT-com-sessão-fake-em-DB" — que dobra o código de auth e adiciona uma camada de indireção que enfraquece a auditabilidade —, optamos pelo Plano B documentado no `TODO.md`: `session.strategy = "jwt"` com `maxAge = 1h`. O token assinado carrega `userId`, `role`, `companyId`, `isActive`; `getCompanyContext()` lê desse shape sem precisar de query por request.

Consequências pra esta seção:
- `find_session_user` **continua criada e versionada** no banco (M0009 não é removida) e o adapter override em `src/auth.ts` **continua no código**. Os dois ficam dormentes — esperam o dia em que o flip de `"jwt"` → `"database"` no `session` config seja tudo que precisa pra ativá-los.
- A "segunda porta `SECURITY DEFINER`" descrita acima é **infraestrutura pronta**, não código morto. Auditor que veja ela hoje, sem chamada associada, deve ler esta nota e o `TODO.md` (entradas "Plano B para Credentials + database session" + "Migrar pra database session quando Auth.js v5 stable sair").
- Trade-off honesto: enquanto estivermos em JWT, **revogação não é instantânea**. Um user desativado mantém token válido até o `maxAge` (1h) expirar. Mitigação aceita pelo modelo de ameaça atual (colaboradores, não público geral); um ataque de "user demitido continua entrando" tem janela de no máximo 1h. Em produção real, monitorar se 1h é tolerável conforme tráfego — se não for, reduzir `maxAge` ou implementar lista de revogação custom no JWT callback.

**Ativação de conta via token: terceira porta `SECURITY DEFINER`**

`consume_onboarding_token(p_token_raw, p_password_hash)`, criada na M0010. É o passo que fecha o ciclo de autenticação: o usuário recebe um link por e-mail, escolhe a senha, e a conta é ativada.

*Por que `SECURITY DEFINER`.* Ativação é um fluxo **pré-autenticação**. O token bruto chega pelo e-mail; até ele ser resolvido, a aplicação **não sabe a qual empresa o usuário pertence** e portanto não pode `SET app.current_company_id`. Sem essa variável, a RLS em `users` e `onboarding_tokens` bloqueia toda leitura e escrita sob `sonar_app`. O bypass é estruturalmente necessário, exatamente como em `find_user_for_login` (login) e `find_session_user` (sessão) — não é conveniência, é a única forma de o fluxo existir sem afrouxar RLS pra todo mundo.

*Cinco modos de falha, retorno idêntico.* A função sempre retorna **exatamente uma linha** (o `input` é a âncora; token e usuário entram por `LEFT JOIN`). Os modos de falha — `invalid_token`, `already_used`, `expired`, `already_onboarded`, `user_inactive` — devolvem a **mesma estrutura**. O `error_reason` é **informação de auditoria apenas**. O contrato com a aplicação é não-negociável: a rota **colapsa qualquer falha numa única mensagem genérica** ("token inválido") e **nunca** revela qual motivo ocorreu. Revelar o motivo vaza enumeração de tokens e de usuários (ex.: "este token já foi usado" confirma que o token existiu; "usuário já onboardou" confirma identidade).

*Senha provisória no cadastro (M0011).* Member criado pelo admin tem `password_hash` preenchido com uma **senha provisória bcrypt-hashed gerada server-side** — `password_hash` nunca é NULL (decisão deliberada; ver CLAUDE.md §7 "Estado pendente de onboarding"). A provisória **nunca** é exposta fora do servidor (não é retornada, logada nem exibida); ela só arma uma linha de auth completa. O estado "pendente" é marcado por `onboarding_completed = false`, não pela ausência de senha. O usuário recebe o link de onboarding por e-mail e seta a senha real via `consume_onboarding_token`, que vira `onboarding_completed = true`. Enquanto pendente, qualquer tentativa de login falha: `find_user_for_login` compara contra o hash provisório e responde **genericamente** (`invalid_credentials`, sem distinção entre "senha errada" e "ainda não fez onboarding") — não há vetor de enumeração de estado de onboarding via login.

*Correção do modelo na M0012.* A M0010 foi escrita antes da M0011. Ela rejeitava com `user_already_active` quando `is_active = true` — o que, no modelo da M0011 (pendente = `is_active=true` + `onboarding_completed=false`, porque pendente conta no `max_users`), barrava **todo** onboarding legítimo de member criado pelo CRUD do Sprint 1. A M0012 reescreveu a função (`CREATE OR REPLACE`; M0010 fica como registro histórico): a pergunta "já onboardou?" é `onboarding_completed` (→ `already_onboarded`), e member desativado é recusado por guard próprio (`is_active = false` → `user_inactive`, simétrico ao `create_onboarding_token`). O ataque que o guard antigo mirava — link antigo na caixa de entrada de quem já tem conta viva — continua coberto: `already_onboarded` recusa quem já setou senha real. A ativação agora seta `onboarding_completed = true` e **não** mexe em `is_active` (pendente já é ativo no modelo M0011; re-setar seria incoerente, e o guard `user_inactive` já barrou `is_active=false` antes do UPDATE).

*Single-use é race-safe via claim atômico.* O comentário da coluna (M0004) já prometia "single-use enforced by row-level locking inside the function" — a M0010 é onde isso é de fato entregue. O `claim` é um `UPDATE` cujo `WHERE` carrega `consumed_at IS NULL`: sob `READ COMMITTED`, um chamador concorrente bloqueia no lock daquela linha, reavalia o predicado contra a versão committada e casa zero linhas. No máximo um chamador consome o token. A ativação do usuário (`activate`) é condicionada ao `claim`, não ao snapshot de validação — então o perdedor da corrida **não reescreve a senha** e recebe `success=false, error_reason='already_used'`. Sem essa propriedade, dois cliques rápidos no link poderiam ativar a conta duas vezes com senhas diferentes.

*Diferença vs. `find_user_for_login`: sem defesa de timing.* `find_user_for_login` tem defesa de timing porque a entrada é um e-mail (adivinhável, enumerável). Aqui a entrada é um token bruto aleatório de ~256 bits (32 bytes, M0012) — não é adivinhável, e timing diferencial na sua busca não é vetor de enumeração significativo. Mesmo raciocínio de `find_session_user` (token de sessão). A defesa relevante aqui é rate limit por IP na rota, não timing no SQL.

*Hash em SQL, sem `pgcrypto`.* O hash do token é calculado in-SQL com `sha256(bytea)` nativo (PostgreSQL ≥ 11; Neon é PG15+), **não** com `digest()` do `pgcrypto`. `pgcrypto` não está habilitado no banco e adicionar uma extensão só pra um hash amplia a superfície de auditoria sem benefício. A aplicação hasheia idêntico (SHA-256 sobre os bytes UTF-8, hex) — consistente com o contrato de `token_hash` da M0004.

**Emissão de token: quarta porta `SECURITY DEFINER`**

`create_onboarding_token(p_user_id, p_token_raw, p_ttl_hours)`, criada na M0012. É o passo que **emite** o token que o `consume_onboarding_token` depois resolve.

*Por que `SECURITY DEFINER`.* `onboarding_tokens` é write-restricted: `sonar_app` tem só `SELECT` (M0004 GRANT, M0005 REVOKE) e não há policy de write pra ninguém. Por design, tokens só nascem por função controlada — `SECURITY DEFINER` (owner, BYPASSRLS) é o único caminho que pode `INSERT`. Hash + invalidação-de-anteriores + `INSERT` num único contexto transacional evita janela com dois links vivos.

*Raw gerado no Node, nunca no banco, nunca persistido cru.* O token bruto (32 bytes, ~256 bits) é gerado pela aplicação (`generateOnboardingToken`) e passado como parâmetro. A função guarda **só** o `sha256` (core, sem `pgcrypto` — `gen_random_bytes` é pgcrypto-only e não habilitamos) e **nunca** retorna nem persiste o raw. O caller põe o raw **só** no corpo do e-mail — nunca em log, coluna ou chat. O raw é a única credencial que o `consume_onboarding_token` aceita.

*Reenvio supera o link antigo.* Ao reemitir (botão "Reenviar onboarding"), tokens anteriores ainda válidos e não consumidos do mesmo user recebem `consumed_at = NOW()` — aqui `consumed_at` significa "invalidado em", não "o user consumiu". As linhas anteriores ficam como trilha de auditoria das tentativas de reenvio. No máximo um link vivo por vez evita o user se confundir com dois links.

*Modos de falha simétricos ao consume.* Uma linha sempre, `success=false` + `error_reason`: `invalid_ttl` (TTL ≤ 0, barrado antes do `INSERT` pra não estourar o CHECK `expires_after_created` feio), `user_not_found`, `already_onboarded` (não reemite pra quem já tem senha real), `user_inactive` (não manda link pra desativado). TTL default 72h, configurável por chamada.

**Timing-side-channel em login**

Quando o email não existe, retornar mais rápido que "email existe + senha errada" vaza a informação "este email é cadastrado" — vetor clássico de enumeração de usuários. A defesa do Sonar é estrutural, em duas camadas que se reforçam:

**No banco** (`find_user_for_login`): a função sempre retorna uma linha, mesmo quando o email não existe (`LEFT JOIN` partindo do input). Quando o user é NULL, `COALESCE` substitui o `password_hash` por uma constante `FAKE_PASSWORD_HASH` — um hash bcrypt-12 real, gerado uma vez na implementação da migration 0007, do cleartext `"sonar_login_timing_fake_2026"`. O cleartext é público (vive em comentário da própria função); a constância é a defesa.

**No app**: o handler de credentials provider do Auth.js **sempre** roda `bcrypt.compare` no `password_hash` retornado, independente de qualquer outro campo. Bcrypt-12 leva ~250ms; o caso "email existe + senha errada" e o caso "email não existe" consomem o mesmo tempo observável. O app também agrega TODOS os modos de falha (user não encontrado, senha errada, user inativo, empresa suspensa pra admin) numa única resposta com mensagem idêntica.

Sem qualquer um dos dois lados, o outro fica inútil: SQL sem a função sempre-1-row + fake hash deixa o app sem o que comparar; app que faz early-return em `user_is_active=false` antes do `bcrypt.compare` desfaz a equivalência de timing. O `COMMENT ON FUNCTION find_user_for_login` lista esse contrato explicitamente pra fechar o ciclo de auditabilidade.

Implicação importante pra future-proofing: regenerar a constante `FAKE_PASSWORD_HASH` por deploy, mover pra env var ou tornar dependente de ambiente **quebra** a defesa porque introduz variância. A constância é intencional, hardcoded por design — o comentário inline na própria função reforça isso pra quem ler o SQL futuramente.

### 3.9 Pipeline de submissão anônima

A submissão de respostas no Sonar foi projetada pra **eliminar todo estado intermediário identificável** entre o avaliador e o conteúdo do que ele respondeu.

**Single-session no client.** Durante a pesquisa, o estado vive em `useState`/`useReducer` no React. **Zero escrita no banco** antes do submit final. Nem progresso parcial, nem rascunho, nem `pending_session_id`. Member que fechar o browser perde tudo e refaz. O custo é UX (sacrifica progresso entre sessões); o ganho é a eliminação completa de qualquer estado intermediário no banco que pudesse vincular respostas parciais a `evaluator_id` via timing, sessão de auth, ou IP do request.

**Submit atômico.** Quando o member clica "Enviar pesquisa":

1. Transação ACID começa.
2. N rows inseridas em `pending_submissions` (uma por pergunta) + 1 row em `response_final_comments` se houver comentário final.
3. `cycle_assignments.is_completed = true`.
4. Transação commit.

Falha em qualquer etapa = nada persistido. Não existe estado meio-submetido entre `pending_submissions` e `is_completed`.

**`pending_submissions` (schema completo):** `evaluatee_id` (FK), `cycle_id` (FK), `question_snapshot_id` (FK), `evaluator_role` (slug real — o worker reescreve pós-cascata ao mover pra `responses`), `score` (int 1–5), `comment` (text nullable, max 1000 chars). **Não tem** `evaluator_id`, `assignment_id`, `created_at` preciso, nem IP de origem. O único elo de "quem respondeu" é `cycle_assignments.is_completed = true` — e esse é um único bit, não diz **quais** respostas.

**`cycle_assignments` (schema mínimo intencional):** `id`, `cycle_id`, `evaluator_id`, `evaluatee_id`, `evaluator_role`, `template_id`, `is_completed`. **Não tem** `questions_answered`, `last_question_index`, `created_at` de submissão, nem qualquer campo que registre progresso parcial. Cada campo de "progresso" seria uma correlação direta com `pending_submissions`/`responses`; eliminar esses campos elimina a correlação.

### 3.10 Cron shuffle diário

**Frequência: 1×/dia, meia-noite Brasil (UTC-3 → 03:00 UTC).** Madrugada local = mínimo de respondentes ativos = menos chance de race condition entre submit em curso e shuffle. Frequência baixa também é **deliberada**: cron horário rodaria com 1-2 respostas no buffer e não embaralharia nada útil. Cron diário acumula 40-60+ respostas em pesquisa ativa, o shuffle é estatisticamente forte.

**Processo (uma única transação):**

1. Lê todas as rows de `pending_submissions`.
2. Embaralha em memória (Fisher-Yates).
3. **Para cada `evaluatee` no batch**, lê `evaluator_role_categories` da empresa do evaluatee, conta respostas por `hierarchy_level`, e **aplica o algoritmo de cascata (§3.5)** — produz o `evaluator_role` final pra cada response (pode ser o original, pode ser o de outra categoria após cascata, pode ser `'general'`).
4. INSERT em batch em `responses` com `inserted_at_day = NOW()::date` e `evaluator_role` pós-cascata. Idem `response_final_comments`.
5. `DELETE FROM pending_submissions` (zera o buffer).
6. Commit.

Resultado: `responses` recebe N respostas embaralhadas e já agregadas conforme a regra de privacidade. **Zero timestamps em hora/minuto/segundo.** Ordem dentro do dia é perdida (embaralhada e gravada sem horário).

**`responses` (schema final, permanente):** `id` (UUID v4), `cycle_id`, `evaluatee_id`, `question_snapshot_id`, `evaluator_role` (slug pós-cascata: `'self'` / categoria do snapshot / `'general'`), `score`, `comment`, `inserted_at_day` (`DATE`). **Não tem `evaluator_id`, `assignment_id`, timestamp preciso, IP, user-agent.** UUID v4 evita reconstrução por ordem de inserção (§3.2).

**Trade-off explícito (worker mais complexo):** o worker precisa ler `evaluator_role_categories` por empresa e aplicar a cascata por evaluatee — mais código, mais testes — em troca de schema mais limpo (sem `effective_role_for_report` congelado em `cycle_assignments`). Single source of truth da regra: `responses.evaluator_role`, gravado pelo worker.

### 3.11 Mitigação de buffer attack

**Ataque considerado.** Atacante com acesso ao Neon (operador Serraggio hipoteticamente malicioso, ou intruso com credencial roubada) pode ler `pending_submissions` **antes** do cron rodar, cruzar com `cycle_assignments` (registros `is_completed = true` recentes via auditoria de log/replay), e deduzir qual row do buffer corresponde a qual `evaluator_id`. Janela teórica: até 24h, até o próximo shuffle.

**Mitigação 1 — Logs externos.** Toda query a `pending_submissions` (do app, do worker, **e** ad-hoc por operador) é registrada em serviço externo (Better Stack ou Axiom — decisão pendente; ver `CLAUDE.md` §6). Log captura: timestamp wall-clock, role/usuário do banco que fez a query, query SQL exata, count de rows afetadas/retornadas. Logs externos:

- **Não podem ser editados pelo atacante.** Conta separada da conta principal Serraggio; permissões mínimas (Roberto não pode deletar logs).
- **Auditáveis pelo cliente.** Serraggio publica acesso read-only pra colaboradores da empresa-cliente que pedirem (Jobin pode auditar tudo).
- **Retention mínimo 90 dias.**

**Mitigação 2 — Cláusula penal contratual.** Serraggio Consultoria e Serviços Ltda assina contrato com cada empresa cliente com **cláusula penal anti-corrupção**. Caso seja provado (via logs externos) que houve tentativa de quebra de anonimato, a empresa-cliente pode acionar Serraggio pelo valor acordado em contrato. A cláusula cria **custo concreto** pra quebra. Combinada com logs externos imutáveis, o ataque vira detectável **e** caro — não é só "confia em mim".

**Mitigação 3 — TTL natural curto.** `pending_submissions` dura no máximo ~24h (até o próximo cron). Após o shuffle, é limpa por `DELETE`. O atacante tem janela curta pra explorar — **não acumula histórico atacável**.

**Mitigação 4 — Privilégio mínimo do role da aplicação.** `sonar_app` (role usado pelo app) tem RLS forçada em `pending_submissions`: pode INSERT (submit) e SELECT (worker), **não pode UPDATE/DELETE**. O `DELETE` final vai pelo role privilegiado que roda o cron (`neondb_owner` ou role dedicado), e fica auditado nos logs externos. Mesmo se um atacante comprometer `sonar_app`, não consegue limpar o buffer pra esconder rastro — qualquer leitura é loggada.

A combinação 1+2+3+4 não torna o ataque impossível — torna o ataque **detectável, custoso e com janela curta**. Esse é o nível de defesa honesto do modelo "anonimato auditável" do Sonar (§1).

### 3.12 Snapshot imutável de perguntas/templates

**Razão.** Comparação temporal entre ciclos (member quer ver evolução ano após ano) só é honesta se perguntas antigas mantiverem o texto **exato** de quando foram respondidas. Edição do pool (admin renomear "Comunica bem" pra "Comunica-se com eficácia") **não pode** alterar pesquisas em andamento ou finalizadas — senão um dashboard de 2027 dizendo "você melhorou em comunicação desde 2026" estaria mentindo (medindo perguntas diferentes).

**Implementação: tabelas separadas.**

| Pool (editável) | Snapshots (imutáveis) |
|---|---|
| `sections` | `cycle_snapshot_sections` |
| `questions` | `cycle_snapshot_questions` |
| `templates` | `cycle_snapshot_templates` |
| `template_sections` (junction) | `cycle_snapshot_template_sections` |
| `section_questions` (junction) | `cycle_snapshot_section_questions` |

Quando um ciclo vira `active`, o sistema **copia** as rows relevantes do pool pras tabelas de snapshot, e popula `cycle_assignments.template_id` apontando pro snapshot do template do avaliado (não pro pool). `responses.question_snapshot_id` aponta pra `cycle_snapshot_questions.id` (não `questions.id`) — assim, mesmo se admin renomear a question no pool, a resposta histórica mantém o texto original.

**READ ONLY via trigger.** Tabelas `cycle_snapshot_*` têm trigger Postgres que **bloqueia UPDATE e DELETE**. Apenas INSERT é permitido (no momento da criação do snapshot, em uma transação que vira `active`). Razão: imutabilidade explícita no banco — mesmo SQL ad-hoc por super_admin não pode alterar. Defesa em profundidade, não substituição da boa intenção.

**Decisão arquitetural: tabelas separadas vs flag.** Considerada a alternativa de manter `sections`/`questions`/`templates` com uma flag `is_snapshot` e `cycle_id` opcional, mas rejeitada: (a) torna toda query do CRUD do pool ter que filtrar `is_snapshot = false`, fácil esquecer e vazar snapshot pra UI de edição; (b) torna toda query de pesquisa filtrar por `cycle_id` e `is_snapshot = true`, idem; (c) READ ONLY via trigger fica mais complicado (precisa diferenciar UPDATE em snapshot vs pool). Tabelas separadas mantêm os dois contextos (pool/CRUD vs pesquisa/snapshot) com queries naturalmente disjuntas e schema mais legível.

---

## 4. O que cada parte precisa confiar

Anonimato auditável não significa "ninguém precisa confiar em ninguém". Significa que a confiança está distribuída e cada parte é verificável:

| Você precisa confiar que... | Como verificar |
|---|---|
| ...o código deployado em produção é o código do repositório público. | Endpoint `/audit/schema-hash` expõe o hash do schema em produção. Você compara com o hash do repo. |
| ...a Serraggio respeita o contrato. | Contrato é jurídico e tem cláusula penal financeira. Quebra é actionable em tribunal. |
| ...o provedor de nuvem (Vercel, Neon) não está espionando. | Você não tem como. Mas eles também hospedam Spidergap, Lattice, e outros — o problema é o mesmo em qualquer SaaS. |
| ...os outros respondentes não combinaram entre si pra te identificar. | Não tem como. Mas isso vale pra qualquer pesquisa anônima na história. |

---

## 5. O que NÃO conseguimos garantir (sendo honestos)

### 5.1 Identificação por estilo de escrita
Se você comenta usando bordões pessoais ("é nóis", "manéu", expressões idiomáticas suas), ou referencia eventos específicos ("aquele projeto que fizemos em fevereiro"), o avaliado pode identificá-lo mesmo com a arquitetura do Sonar.

**Onde a plataforma age**:
- Comentários são opcionais por padrão.
- Quando o admin configura comentários como obrigatórios, o sistema exibe aviso em destaque sobre o aumento de risco e linka pra documentação explicativa.
- Ao lado do campo de comentário, há orientação clara sobre boas práticas e um prompt copiável pra que o respondente normalize o próprio texto via IA antes de colar.

**Onde a responsabilidade é do respondente**:
A plataforma garante anonimato arquitetural. **Preservar esse anonimato no conteúdo que você escreve é responsabilidade sua.** O Sonar oferece orientação e ferramentas, mas não pode reescrever comportamento humano — se você decide escrever "fui eu, fulano, que estou comentando isto", a arquitetura não tem como impedir.

### 5.2 Comprometimento total da infraestrutura
Se a infraestrutura da Vercel, Neon ou Serraggio for completamente comprometida (atacante com acesso root a tudo), o atacante consegue ler logs em tempo real e reconstruir vínculos. Isso vale pra qualquer SaaS no mundo. **Mitigação**: práticas padrão de segurança (2FA, rotação de credenciais, logs externos imutáveis).

### 5.3 Análise estatística sofisticada com poucos respondentes
Se há apenas 2 ou 3 respondentes e suas respostas têm padrões muito distintos, alguém com acesso aos dados agregados pode tentar deduzir autoria. Por isso temos a regra de mínimo de respondentes pra liberar relatório, e o agrupamento de classes.

### 5.4 Coação fora do sistema
Se um chefe coage subordinados a mostrarem suas respostas antes de submeter, o Sonar não pode impedir. Isso é problema de cultura organizacional, não técnico.

---

## 6. Auditando o Sonar você mesmo

O código fonte completo do Sonar está em [GitHub - link a definir]. Você pode:

1. **Clonar o repositório** e ler o schema em `src/db/schema/` pra confirmar a separação descrita em §3.1 (`cycle_assignments`, `pending_submissions`, `responses`, `response_final_comments`, `cycle_snapshot_*`).
2. **Ler os endpoints de submissão** em `src/app/api/responses/` (ou a server action equivalente) pra confirmar o logging mínimo descrito em §3.7 + o submit atômico descrito em §3.9.
3. **Ler o worker de shuffle** em `src/lib/anonymity/shuffle-worker.ts` pra confirmar o embaralhamento + a aplicação da cascata descritos em §3.5 + §3.10.
4. **Ler o trigger READ ONLY** das tabelas `cycle_snapshot_*` (migration de criação) pra confirmar a imutabilidade descrita em §3.12.
5. **Comparar o hash do schema em produção** (`GET /audit/schema-hash`) com o do repositório.
6. **Pedir os logs externos** (acessíveis em conta separada, ver §3.11) pra auditar acessos a `pending_submissions` e ações administrativas.

Se você encontrar uma falha que vaze anonimato, abra uma issue no GitHub — ou, se preferir contato privado, envie email para o canal listado no README.

---

## 7. Mudanças nesta política

Cada mudança neste documento é registrada em commit no repositório público. Não há versão "interna" deste documento — o que está aqui é o que está no produto.

**Última atualização** (2026-05-21): buffer migrado de Redis pra Neon `pending_submissions` (mesma DB, transação ACID atômica, RLS + logs externos pra auditoria). Modelo de avaliação 360 documentado em detalhe (templates por cargo do avaliado; snapshot imutável em tabelas separadas `cycle_snapshot_*` com trigger READ ONLY; hierarquia de categorias `evaluator_role_categories` com cascata híbrida ≥3). Submissão single-session no client com zero escrita pré-submit. Cron shuffle diário aplica cascata em tempo de gravação (`responses.evaluator_role` pós-cascata, sem `effective_role_for_report` congelado em assignments). Mitigação de buffer attack via logs externos + cláusula penal contratual + TTL natural curto.

**Anterior**: revisão de schema crítico (multi-tenancy, Redis buffer, regra de agrupamento detalhada, dois tipos de comentário, suspensão granular).
