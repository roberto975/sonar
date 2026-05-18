# PRODUCT.md

> Especificação funcional do Sonar — quais telas existem, o que cada uma faz, e o modelo conceitual que conecta tudo.
>
> Decisões de arquitetura ligadas a anonimato moram em `ANONYMITY.md`. Padrões de código moram em `CLAUDE.md`. Cronograma e marcos moram em `ROADMAP.md`.

---

## 1. Modelo conceitual

### Entidades principais

- **Empresa**: a organização cliente do Sonar (ex.: Jobin). **O Sonar é multi-tenant desde o V1** — uma instância do Sonar hospeda várias empresas simultaneamente, com isolamento absoluto entre elas (via RLS no Postgres + helper centralizado de autorização).
- **Usuário**: pessoa cadastrada no sistema, com papel `super_admin` (Serraggio, opera transversal), `admin` (admin da empresa-cliente) ou `member` (funcionário comum). Exceto `super_admin`, todo usuário pertence a exatamente uma empresa.
- **Ciclo de Avaliação**: uma rodada de avaliação 360, com período (data início/fim), nome e descrição. Pertence a uma empresa.
- **Pergunta**: uma questão de escala Likert 1-5, pertencente a uma **Seção** (ex.: "Liderança", "Competências Técnicas"). Perguntas e seções são por empresa — cada empresa tem as suas.
- **Seção**: agrupamento temático de perguntas (ex.: "Comportamental", "Engajamento").
- **Template de Avaliação**: subconjunto de perguntas selecionadas — define quais perguntas um determinado avaliador responde sobre um determinado avaliado.
- **Assignment**: o vínculo "X avalia Y neste ciclo usando o template Z, no papel de par/líder/gestor/autoavaliação". Tem status (pendente / concluído) e dois campos de papel: `evaluator_role_original` (papel real configurado pelo admin) e `effective_role_for_report` (papel que aparece no relatório após aplicação da regra de agrupamento — ver §3.6).
- **Response**: uma resposta individual (nota + comentário opcional) a uma pergunta de um ciclo, **sem identificação do respondente** (apenas o papel efetivo).
- **Comentário final**: comentário textual livre que o respondente pode (ou deve, se obrigatório) deixar ao fim da pesquisa, separado dos comentários por pergunta.

### Modelo de cobrança

Cada empresa contrata o Sonar com um **número fixo de usuários** (`max_users`) e um **preço por usuário** (`price_per_user_brl`, default R$ 9,99/mês, ajustável caso a caso). Faturamento é externo ao sistema — o Sonar apenas controla o limite. Tentativa de cadastrar usuário além do limite resulta em erro com mensagem pedindo contato com Serraggio.

A empresa pode estar `is_active = true` (operando) ou `is_active = false` (pagamento pendente). Suspensão é granular — ver §3.8.

### Hierarquia de papéis no ciclo

Os papéis de quem avalia quem:
- **Autoavaliação** (`self`): o próprio avaliado.
- **Par** (`peer`): colega em nível hierárquico equivalente.
- **Líder** (`leader`): chefe imediato ou liderança.
- **Gestor** (`manager`): nível acima da liderança.

Um mesmo ciclo pode ter qualquer combinação dessas — alguns avaliados terão só par + líder + autoavaliação; outros terão peer + leader + manager + self; etc. Quem define é o admin no wizard.

---

## 2. Mapa de telas

### 2.1 Públicas (sem login)

#### Landing page (`/`)
Comunicação simples e direta do que o Sonar é. Não é página de venda institucional pesada — é página de produto.

Seções:
- Hero: headline ("Pulsos no escuro. Ecos lúcidos.") + subhead explicando 360 + CTA "Entrar"
- Como funciona: 3 colunas explicando o ciclo (admin cria → respondentes anônimos → relatório agregado)
- Por que anonimato auditável: link pra `ANONYMITY.md`
- Footer com link pro GitHub, licença, contato

#### Login (`/login`)
- Campo email + senha
- Botão "Entrar"
- Link "Esqueci minha senha" (V1.1)
- Sem opção de auto-cadastro — usuários são criados pelo admin.

#### Onboarding (`/onboarding?token=...`)
- Acessada via link enviado por e-mail quando o usuário é incluído pela primeira vez numa pesquisa.
- Mostra: nome e email pré-preenchidos (do token), campo "criar senha", campo "confirmar senha".
- Após submeter, faz login automático e redireciona pra dashboard.
- Mesmo link/fluxo se o usuário **já tem** conta (apenas vai direto pro login) — sem revelar status de cadastro pra observadores de e-mail.

### 2.2 Área autenticada (todos os usuários)

#### Dashboard (`/dashboard`)
A tela inicial após login. Mostra:
- **Minhas avaliações pendentes**: lista de pesquisas que o usuário precisa responder, cada uma com nome do ciclo, "avaliando: [nome do avaliado]", papel (par/líder/gestor/auto), e prazo. Botão "Responder".
- **Minhas avaliações enviadas**: lista de pesquisas já submetidas, com indicação visual de status. Sem permitir editar.
- **Meu relatório** (quando aplicável): card com link pra `/relatorio/[cycle_id]` quando o ciclo terminou e há respondentes suficientes.

#### Responder pesquisa (`/avaliar/[assignment_id]`)
- Cabeçalho: nome do ciclo, avaliado, papel.
- Lista de perguntas, agrupadas por seção.
- Cada pergunta tem o componente Likert 1-5 (do design system).
- **Comentário por pergunta** (somente se `enable_per_question_comments = true` no ciclo): logo abaixo de cada pergunta, campo de texto livre. Opcional por padrão; obrigatório se `per_question_comments_required = true`.
- **Comentário final** (somente se `enable_final_comment = true` no ciclo): ao fim da pesquisa, antes do botão de enviar, campo de texto livre. Opcional por padrão; obrigatório se `final_comment_required = true`.
- **Ícone de informação ao lado de cada campo de comentário** com tooltip "Boas práticas pra preservar seu anonimato". O tooltip expande pra modal/popover com dois recursos:
  1. **Lista de boas práticas**: evite bordões pessoais, expressões idiomáticas regionais, referências a eventos específicos identificáveis, frases que você sabe que são suas marca registrada.
  2. **Botão "Copiar prompt de normalização"**: copia pro clipboard um prompt pronto pra o usuário levar ao Claude/ChatGPT dele e normalizar o próprio texto antes de colar. Texto do prompt:
     > "Reescreva o texto a seguir preservando o feedback factual, mas removendo: bordões pessoais, referências a eventos específicos identificáveis, expressões idiomáticas regionais, e qualquer detalhe que possa identificar o autor. Mantenha o conteúdo objetivo. Texto: [texto do usuário]"
  Esta escolha é deliberada: a plataforma não chama IA por conta própria (custo + dependência no caminho crítico de submissão), mas empodera o usuário a fazer isso por si.
- **Quando comentários são obrigatórios** (qualquer um dos dois tipos): exibir banner em destaque no topo da página com cor de alerta (semantic warning/danger), texto explícito ("Comentários obrigatórios neste ciclo aumentam o risco de identificação por estilo de escrita. Saiba mais."), e link pra `docs/COMMENTS_RISK.md` no repositório.
- Botão "Enviar avaliação" — submete tudo de uma vez. Sem salvar rascunho na V1 (V1.1 considera).
- Após enviar, redireciona pra dashboard com toast "Avaliação enviada com sucesso. Obrigado."

#### Meu relatório (`/relatorio/[cycle_id]`)
Aparece apenas quando o ciclo terminou e há respondentes suficientes (ver `ANONYMITY.md` §3.5).

- Cabeçalho: nome do ciclo, período.
- **Gráfico radar**: cada eixo é uma seção (Comportamental, Técnica, etc.), mostrando nota média geral.
- **Por seção**: bloco expansível mostrando, dentro da seção:
  - Nota média geral
  - Notas por classe (par/líder/gestor) **conforme regra de agrupamento** (`ANONYMITY.md` §3.5 + §3.6).
  - Autoavaliação sempre destacada separadamente.
- **Por pergunta**: detalhamento por pergunta individual com nota média e distribuição.
- **Comentários por pergunta** (se o ciclo teve `enable_per_question_comments`): lista de comentários textuais embaralhados (ver `ANONYMITY.md` §3.4), exibidos dentro do bloco da pergunta correspondente. Agrupados pela mesma regra das notas.
- **Comentários finais** (se o ciclo teve `enable_final_comment`): lista de comentários gerais sobre o avaliado, em seção separada ao fim do relatório, embaralhados. Agrupados pela mesma regra.
- Botão "Baixar PDF": gera versão imprimível do relatório.

#### Configurações (`/configuracoes`)
- **Conta**: alterar senha. Email é fixo (definido pelo admin).
- **Aparência**: switch tema claro/escuro.

### 2.3 Área administrativa (apenas admin)

Acesso via item de menu visível apenas pra usuários com papel `admin`.

#### Cadastro de funcionários (`/admin/funcionarios`)
- Lista de funcionários cadastrados (nome, email, papel).
- Botão "Cadastrar novo": modal com nome, email, papel. Após salvar, o usuário **não recebe e-mail imediatamente** — apenas é registrado.
- Botão "Importar CSV": upload de arquivo com colunas `nome,email,papel`. Sistema valida e cria em lote.
- Cada funcionário tem ação "Editar" e "Desativar" (não deletar — preserva histórico).

#### Criar ciclo de avaliação (`/admin/ciclos/novo`)
Wizard de 4 telas, navegação linear com indicador de progresso (stepper do design system).

**Tela 1 — Dados básicos**
- Nome do ciclo
- Descrição
- Período de avaliação (data início + data fim)
- **Configuração de comentários** (4 toggles condicionais):
  - Toggle "Habilitar comentário por pergunta" (default: false). Se ativado, abre:
    - Toggle "Comentário por pergunta obrigatório" (default: false).
  - Toggle "Habilitar comentário ao final da pesquisa" (default: false). Se ativado, abre:
    - Toggle "Comentário final obrigatório" (default: false).
  - Quando qualquer um dos "obrigatório" é ativado, exibir banner em destaque com cor de alerta, explicando que comentários obrigatórios aumentam o risco de identificação por estilo de escrita, e linkando pra `docs/COMMENTS_RISK.md` no repositório.
- Botão "Próximo"

**Tela 2 — Vincular funcionários**
- Lista de todos os funcionários cadastrados com checkboxes.
- Marcar quais participarão deste ciclo (como avaliados).
- Toggle por funcionário: "Inclui autoavaliação" (default: sim).
- Botão "Próximo"

**Tela 3 — Criar perguntas e templates**

Sub-passo A — perguntas:
- Lista de seções já cadastradas (com botão "Nova seção").
- Dentro de cada seção, lista de perguntas (com botão "Nova pergunta").
- CRUD inline simples.

Sub-passo B — templates:
- Lista de templates já criados pra este ciclo (com botão "Novo template").
- Ao criar template: nome + checkboxes pra selecionar quais perguntas (de quais seções) entram nele.
- Exemplo: template "Liderança completa" inclui todas as 5 seções; template "Funcionário operacional" inclui só 3 seções.

Sub-passo C — atribuir template a cada avaliado:
- Lista dos funcionários selecionados na Tela 2.
- Para cada um, select com os templates criados.

Botão "Próximo".

**Tela 4 — Atribuir respondentes**
- Para cada avaliado, definir quem o avalia e em qual papel:
  - Campo de busca + adicionar respondentes (do cadastro de funcionários).
  - Cada respondente vinculado tem select de papel (par / líder / gestor).
  - A autoavaliação é adicionada automaticamente se foi marcada na Tela 2.
- **Validação**:
  - Se autoavaliação ativada: mínimo total de 3 (1 auto + 2 outros).
  - Se autoavaliação desativada: mínimo total de 2 outros.
  - Avisa visualmente quando o mínimo não é atendido pra um avaliado.
- **Feedback visual de agrupamento de classes** (em tempo real):
  - Aplica a regra de agrupamento (`ANONYMITY.md §3.5`) sobre a configuração atual.
  - Cada classe (par/líder/gestor) que **será agregada** no relatório por ter <2 respondentes recebe borda amarela em destaque, com tooltip explicativo: "Esta classe terá menos de 2 respondentes e aparecerá como 'Feedback geral' no relatório do avaliado para preservar anonimato. Adicione mais respondentes desta classe se quiser que apareça separada."
  - Quando **todas as classes não-self** serão agregadas (caso extremo), borda amarela aparece no bloco inteiro do avaliado com mensagem mais explícita.
  - O admin pode prosseguir mesmo com classes agregadas — é só sinalização, não bloqueio.
- Botão "Revisar e enviar".

**Tela final — Revisão e envio**
- Resumo do ciclo (período, número de avaliados, número total de assignments, classes que serão agregadas).
- Botão "Iniciar ciclo": ao clicar, sistema:
  1. Cria todos os `assignments`.
  2. **Calcula e congela `effective_role_for_report`** de cada assignment aplicando a regra de agrupamento (`ANONYMITY.md §3.5`). Esse valor é o que o worker vai usar pra gravar `responses.evaluator_role`.
  3. Envia e-mail para cada respondente — incluindo:
     - Quem nunca logou: e-mail amigável com link pra `/onboarding?token=...`
     - Quem já logou: e-mail com link pra `/dashboard`
     - O conteúdo do e-mail é **idêntico** nos dois casos (sem revelar status de cadastro).

#### Lista de ciclos (`/admin/ciclos`)
- Tabela com ciclos criados, status (em andamento / encerrado), número de respondentes / total esperado.
- Click leva pra detalhes do ciclo (`/admin/ciclos/[id]`).

#### Detalhes do ciclo (`/admin/ciclos/[id]`)
- Dashboard de acompanhamento:
  - Quantos assignments concluídos / pendentes (sem revelar conteúdo).
  - Para cada avaliado: status agregado ("3 de 5 respondentes concluíram").
- Ações:
  - "Disparar lembrete agora" (envia e-mail pra todos os pendentes).
  - "Encerrar ciclo" (manualmente, antes do prazo).

---

## 3. Regras de negócio críticas

### 3.1 Cadastro lazy
Usuários cadastrados pelo admin **não recebem e-mail imediatamente**. Só recebem o primeiro e-mail quando incluídos em algum ciclo (como respondentes ou como avaliados). Isso evita ruído e mantém o cadastro como ato administrativo silencioso.

### 3.2 E-mail unificado pra onboarding e login
O e-mail de notificação de ciclo tem **conteúdo idêntico** pra novos e já cadastrados. O link contém um token que o servidor inspeciona pra decidir o redirecionamento (`/onboarding` ou `/login`). Razão: ver `ANONYMITY.md` §5 — evita vazamento de metadata via observação de padrões de e-mail.

### 3.3 Submissão é única e final
Não há "salvar rascunho" na V1. Ao clicar "Enviar avaliação", todas as respostas vão de uma vez pro buffer. Razão: simplicidade + reduzir superfície de logging.

### 3.4 Mínimo de respondentes
- Com autoavaliação: 3 totais (1 auto + 2 outros).
- Sem autoavaliação: 2 outros.
- Pra liberar relatório ao avaliado: 2 totais respondentes.
- Pra exibir notas separadas por classe no relatório: 2 em cada classe.

### 3.5 Comentários
- O ciclo suporta **dois tipos independentes** de comentário, configurados pelo admin no wizard:
  - **Comentário por pergunta**: aparece logo abaixo de cada pergunta na pesquisa. Útil pra feedback granular.
  - **Comentário final**: aparece uma única vez ao fim da pesquisa. Útil pra feedback geral sobre o avaliado.
- Cada tipo tem dois toggles:
  - `enable_*`: liga o tipo de comentário no ciclo (default: false).
  - `*_required`: torna obrigatório se ligado (default: false). Só faz sentido se `enable_*` está true.
- **Quando qualquer "obrigatório" é ativado no wizard**, o sistema mostra aviso em destaque com cor de alerta, explicando que isso aumenta risco de identificação por estilo de escrita e linkando pra `docs/COMMENTS_RISK.md` (publicado no repositório). Mesmo aviso aparece pro respondente no topo da tela de pesquisa.
- Comentários são embaralhados pelo worker (no momento de gravar em `responses` / `response_final_comments`) e re-embaralhados na exibição do relatório.
- A regra de agrupamento de classes (§3.6) se aplica também aos comentários — quando uma classe é agregada, seus comentários entram em "Feedback geral".
- Cada campo de comentário na tela de resposta tem ícone de orientação ao lado (ver §2.2) com boas práticas e prompt copiável pra normalização externa via IA.

### 3.6 Agrupamento de classes no relatório

Quando o admin clica "Iniciar ciclo", o sistema aplica esta regra pra cada avaliado e congela o resultado em `assignments.effective_role_for_report`:

```
Para cada avaliado:
  counts = contagem de respondentes por classe não-self (peer, leader, manager)
  classes_with_2_or_more = classes onde count >= 2
  classes_singular = classes onde count == 1

  Cenário A — TODAS as classes têm >= 2 respondentes:
    Cada assignment mantém o role original (peer/leader/manager).

  Cenário B — EXATAMENTE UMA classe tem >= 2 e o resto tem 1 cada:
    Assignments dessa classe mantêm o role original.
    Assignments do resto recebem role 'aggregated'.
    No relatório aparece: "[classe principal] (N)" + "Feedback geral (M)".

  Cenário C — Qualquer outra configuração:
    Todos os assignments não-self recebem role 'aggregated'.
    No relatório aparece apenas: "Feedback geral (total)".

  Autoavaliação SEMPRE mantém role 'self', nunca é agregada.
```

O worker, ao processar o buffer Redis, lê `effective_role_for_report` (não o original) e grava esse valor em `responses.evaluator_role`.

**Por que congelar no início do ciclo**: estabilidade pro respondente (mesma regra durante todo o ciclo, mesmo que algum respondente desista) e simplicidade na query de relatório (sem lógica de agregação em read time).

### 3.7 Relatório só disponível após ciclo encerrado
Mesmo que todas as respostas cheguem antes do prazo, o relatório só é gerado após a data fim do ciclo. Razão: garantir que o worker de shuffle tenha rodado pelo menos uma vez sobre o conjunto completo.

### 3.8 Suspensão de empresa (`is_active = false`)

Quando uma empresa está suspensa por inadimplência:

- **`admin` da empresa**: NÃO consegue logar. Vê mensagem clara pedindo contato com Serraggio.
- **`member` da empresa**: LOGA normalmente. Pode responder pesquisas em andamento. Pode ver relatórios disponíveis.
- **Criação de novos ciclos**: bloqueada (rota faz `assertCompanyActive`).
- **Ciclos em andamento**: fluem normalmente. Worker de shuffle continua processando.
- **`super_admin` (Serraggio)**: sempre acessa, inclusive empresas suspensas, pra investigar/conversar.

Filosofia: a suspensão não pune os funcionários do cliente atrasado. Ela só dificulta a vida do admin, que é quem fala com Serraggio. Dados ficam intactos durante a suspensão.

### 3.9 Limite de usuários por empresa

Cada empresa tem `max_users` definido no momento da ativação pelo super_admin. Tentativa de cadastrar usuário ativo além do limite resulta em erro com mensagem: "Limite de usuários atingido. Entre em contato com Serraggio para aumentar a quantidade contratada."

Enforcement em duas camadas:
- **Aplicação**: função `assertCanAddUser(companyId)` chamada nas rotas de criação (cadastro individual + importação CSV).
- **Banco**: trigger `BEFORE INSERT ON users` valida `count(*) WHERE company_id = NEW.company_id AND is_active = true < companies.max_users`. Bypass apenas para `super_admin`.

Usuários **pendentes de onboarding contam para o `max_users`**. Um member recém-cadastrado pelo admin é criado `is_active = true` (apenas `onboarding_completed = false` até ele escolher a senha — ver M0011), então o trigger acima já o conta e o limite é enforçado **no cadastro**, não só na ativação. Razão: o pendente é um slot reservado — a decisão administrativa de incluir aquela pessoa já foi tomada; tratá-lo como inexistente até o onboarding permitiria estourar o contrato comercial com cadastros em massa que "não contam ainda". É a postura conservadora que protege o contrato Serraggio × cliente. Nenhuma mudança no trigger M0001 — `WHERE is_active = true` já implementa isso.

Quando o cliente solicita aumento, o super_admin atualiza `max_users` e o sistema registra a mudança em `company_changes` (auditoria).

---

## 4. Fora de escopo do MVP (V1.0)

Estes itens foram considerados e adiados pra V1.1 ou V2:

- **Rascunho de avaliação** (salvar parcial e voltar depois). V1 exige submissão única.
- **Self-nomination** (avaliado escolhe quem o avalia). V1 atribuição é 100% admin.
- **Recuperação de senha por e-mail**. V1 não tem — admin redefine manualmente em caso de problema.
- **UI de super_admin pra cadastrar empresas**. V1 a Serraggio cadastra direto no banco. UI vem na V1.1.
- **Processamento de pagamento**. V1 faturamento é externo, manual.
- **Substituição de respondente mid-ciclo**. V1 não permite (`effective_role_for_report` é congelado no início).
- **Comparação histórica** (entre ciclos diferentes). V1 mostra ciclo isolado.
- **Dashboards analíticos pro admin** (visão consolidada do ciclo todo, médias gerais, etc.). V1 só mostra status de conclusão.
- **PDI / plano de desenvolvimento** vinculado ao relatório. V1 só gera relatório, sem fluxo de ação.
- **Aprovação/moderação de comentários** pelo admin. V1 vai direto pro relatório.
- **Notificações in-app**. V1 só notifica por e-mail.
