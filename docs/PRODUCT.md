# PRODUCT.md

> Especificação funcional do Sonar — quais telas existem, o que cada uma faz, e o modelo conceitual que conecta tudo.
>
> Decisões de arquitetura ligadas a anonimato moram em `ANONYMITY.md`. Padrões de código moram em `CLAUDE.md`. Cronograma e marcos moram em `ROADMAP.md`.

---

## 1. Modelo conceitual

### Entidades principais

- **Empresa**: a organização cliente do Sonar (ex.: Jobin). **O Sonar é multi-tenant desde o V1** — uma instância do Sonar hospeda várias empresas simultaneamente, com isolamento absoluto entre elas (via RLS no Postgres + helper centralizado de autorização).
- **Usuário**: pessoa cadastrada no sistema, com papel `super_admin` (Serraggio, opera transversal), `admin` (admin da empresa-cliente) ou `member` (colaborador comum). Exceto `super_admin`, todo usuário pertence a exatamente uma empresa.
- **Ciclo de Avaliação**: uma rodada de avaliação 360, pertencente a uma empresa. Tem **dois períodos distintos** (ver §3.10):
  - **Período avaliado** (`evaluation_period_start`/`_end`): sobre qual período o respondente reflete (ex.: Q1 2026, 1/jan–31/mar).
  - **Janela de resposta** (`response_window_start`/`_end`): quando o respondente pode submeter (ex.: 5/abr–30/abr). Constraint: `response_window_start ≥ evaluation_period_end`.

  Estado (`draft` / `active` / `closed`, **irreversível** — ver §3.10).
- **Pergunta** (`questions`): questão de escala Likert 1-5, pertencente a uma **Seção** (ex.: "Liderança", "Competências Técnicas"). Editável no pool da empresa. Pode ter um texto opcional **"Como interpretar esta pergunta"** (`questions.description`, até 1000 caracteres, M0039 — decisão 07/12/2026), que o respondente vê recolhido abaixo da pergunta e que o relatório também mostra. Congelado no snapshot na ativação, como o texto da pergunta.
- **Seção** (`sections`): agrupamento temático de perguntas (ex.: "Comportamental", "Engajamento"). Editável no pool. Perguntas e seções são por empresa — cada empresa tem as suas.
- **Template de Avaliação** (`templates`): conjunto de seções/perguntas que define a pesquisa **aplicada a um avaliado específico**, com base no cargo do avaliado (não do avaliador — ver "Modelo de avaliação 360" abaixo). Editável no pool.
- **Categoria de avaliador** (`evaluator_role_categories`, per-empresa): hierarquia dos papéis que um respondente pode ter. Cada categoria tem `slug`, `display_name`, `hierarchy_level` (int — defaults `self=0`, `subordinate=10`, `peer=20`, `leader=30`, `manager=40`; gaps de 10 permitem inserção de customizadas) e `is_system` (true pros 5 defaults, false pras customizadas). Empresa pode adicionar customizadas (ex.: "Cliente interno") via tela admin "Categorias de avaliadores" (Sprint 1 dia 4-5+); **não pode** deletar nem alterar `slug`/`hierarchy_level` das 5 system, mas pode renomear `display_name`. Categorias customizadas usam soft-delete (`is_deleted`); relatórios antigos preservam o `display_name`. Ver §3.6.
- **Escala de resposta** (`scales`, per-empresa): conjunto de **5 rótulos ordenados** (1→5) que define como as opções aparecem no Likert da pesquisa. 3 system seedadas por empresa — "Concordância" (Discordo totalmente…Concordo totalmente), "Frequência" (Nunca…Sempre), "Satisfação" (Muito insatisfeito…Muito satisfeito) — **view-only**. Admin cria customizadas via tela "Escalas". Cada **ciclo** usa **uma** escala (escolhida na Tela 1 do wizard) e **congela** seus rótulos na ativação (`cycles.scale_id` → `scale_name`/`scale_labels`; ver `ANONYMITY.md` §3.12), então editar/arquivar uma escala não altera ciclos já iniciados. Soft-delete via `is_active`.
- **Snapshot do ciclo** (`cycle_snapshot_sections` / `_questions` / `_templates` / `_template_sections`): cópia **imutável** das perguntas, seções e templates relevantes congelada no momento em que o ciclo vira `active`. Pool da empresa continua editável; pesquisas em andamento e finalizadas mantêm o texto exato. Imutabilidade explícita via trigger READ ONLY no banco. Ver `ANONYMITY.md` §3.12.
- **Atribuição** (`cycle_assignments`): vínculo "X avalia Y neste ciclo, no papel R, usando o template T". Campos: `evaluator_id`, `evaluatee_id`, `evaluator_role` (papel **real** configurado pelo admin — sem "original/effective"; a regra de agrupamento §3.6 é aplicada **pelo worker em tempo de shuffle**, não congelada aqui), `template_id` (template congelado no snapshot, atribuído ao avaliado), `is_completed` (boolean, default false — único bit que indica "respondeu sim/não", **sem progresso parcial**; ver §3.11). Sem `created_at` de submissão (não existe submissão parcial — ver `ANONYMITY.md` §3.9).
- **Buffer de submissão** (`pending_submissions`): tabela intermediária no mesmo banco (Neon) onde respostas ficam entre o submit e o **fechamento do ciclo**. **No fechamento** (cron diário, §3.10 + `ANONYMITY.md` §3.10), o worker lê o buffer daquele ciclo, embaralha, aplica o agrupamento de classes (§3.6) sobre o conjunto final de respondentes, grava em `responses`, e remove as rows processadas. Enquanto o ciclo está ativo as respostas ficam intactas aqui e **não há relatório** (decisão 2026-06-09). Acesso é auditado por logs externos (ver `ANONYMITY.md` §3.11). Campos: `evaluatee_id`, `cycle_id`, `question_snapshot_id`, `evaluator_role` (slug real), `score`, `comment` — **sem `evaluator_id`, sem `assignment_id`, sem timestamp preciso**.
- **Resposta** (`responses`): registro permanente, **sem identificação do respondente**. Campos: `id` (UUID v4), `cycle_id`, `evaluatee_id`, `question_snapshot_id`, `evaluator_role` (slug **pós-agrupamento** gravado pelo worker — pode ser a categoria original, a do receptor do trecho agrupado, ou `'general'`), `score`, `comment`, `inserted_at_day` (`DATE`, não timestamp — sem hora/minuto/segundo). Sem `evaluator_id`, sem `assignment_id`. Ver `ANONYMITY.md` §3.9–§3.10.
- **Comentários** ficam em `responses.comment`, de duas formas (ver §3.5): **um por pergunta**, somente nas perguntas com `questions.supports_comment = true`, e, desde a M0046 (14/12/2026), **um por seção**, sobre a seção como um todo, numa linha própria de `responses` (seção + texto, sem nota). Não existe comentário final da avaliação inteira nem tabela `response_final_comments`: o modelo C1 substituiu os 4 toggles + comentário final por algo mais simples.

### Modelo de cobrança

Cada empresa contrata o Sonar com um **número fixo de usuários** (`max_users`) e um **preço por usuário** (`price_per_user_brl`, default R$ 9,99/mês, ajustável caso a caso). Faturamento é externo ao sistema — o Sonar apenas controla o limite. Tentativa de cadastrar usuário além do limite resulta em erro com mensagem pedindo contato com Serraggio.

A empresa pode estar `is_active = true` (operando) ou `is_active = false` (pagamento pendente). Suspensão é granular — ver §3.8.

### Hierarquia de papéis no ciclo

Categorias padrão (entidade `evaluator_role_categories`):
- **Autoavaliação** (`self`, `hierarchy_level=0`): o próprio avaliado.
- **Liderado** (`subordinate`, `hierarchy_level=10`): alguém que o avaliado lidera — perspectiva ascendente (subordinado avaliando o gestor).
- **Par** (`peer`, `hierarchy_level=20`): colega em nível hierárquico equivalente.
- **Líder** (`leader`, `hierarchy_level=30`): chefe imediato ou liderança.
- **Gestor** (`manager`, `hierarchy_level=40`): nível acima da liderança.

Estas 5 categorias são `is_system = true` e são seedadas em toda empresa nova. Empresa pode **adicionar customizadas** (ex.: "Cliente interno") via tela admin "Categorias de avaliadores" (Sprint 1 dia 4-5+). Os gaps de 10 em 10 existem pra permitir inserção de customizadas em níveis intermediários (ex.: `level=15` entre `subordinate` e `peer`). Empresa **não pode** deletar nem alterar `slug`/`hierarchy_level` das 5 system; pode renomear `display_name` (tradução, ajuste vocabular). Customizadas podem ser soft-deletadas (`is_deleted=true`); ciclos antigos preservam o `display_name` original via lookup tolerante a deletadas.

Um mesmo ciclo pode ter qualquer combinação dessas — alguns avaliados terão só par + líder + autoavaliação; outros terão peer + leader + manager + self + customizadas; etc. Quem define é o admin no wizard. A **regra de agrupamento de classes** (§3.6) usa `hierarchy_level` pra decidir como categorias com poucos respondentes são agregadas no relatório, preservando anonimato sem descartar respostas.

### Modelo de avaliação 360

O Sonar implementa 360 graus configurável. Cada `cycle_assignment` vincula um avaliado a um avaliador num papel específico, com um template aplicado ao avaliado.

**Templates são por cargo do AVALIADO, não do avaliador.** Quando o admin cria o ciclo, atribui um template a cada avaliado baseado no cargo dele (ex.: "Template Estagiário" pra Roberto, "Template Líder" pra Carla). Quem responde a pesquisa sobre um avaliado vê as perguntas do template **daquele avaliado**, não do template do próprio avaliador.

Exemplo concreto:
- Roberto (estagiário) tem aplicado "Template Estagiário" com 19 perguntas.
- Carla (líder) tem aplicado "Template Líder" com 23 perguntas.
- Quando Roberto avalia Carla, vê as **23 perguntas do template DELA**.
- Quando Carla avalia Roberto, vê as **19 perguntas do template DELE**.
- Roberto se autoavalia: vê as 19 do próprio template (mesma pesquisa — autoavaliação reusa o template do avaliado).

Isso permite que líderes sejam avaliados em perguntas específicas de liderança que estagiários não têm — sem que estagiários respondam perguntas que não fazem sentido pra eles.

**Snapshot imutável.** Quando um ciclo vira `active`, o sistema **congela** via snapshot todas as perguntas, seções e templates relevantes (`cycle_snapshot_*`). O pool da empresa continua editável (admin pode renomear "Comunica bem" pra "Comunica-se com eficácia"), mas pesquisas em andamento e finalizadas mantêm o texto exato de quando o ciclo começou. Razão: comparação temporal honesta — um dashboard de 2027 que diz "você melhorou em comunicação desde 2026" só faz sentido se a pergunta de 2026 for exatamente a mesma de 2026, não a versão atual editada. Detalhe técnico em `ANONYMITY.md` §3.12 (tabelas separadas + trigger READ ONLY).

**Mínimo ≥3 por categoria + agrupamento por hierarquia.** Pra preservar anonimato, sistema só mostra uma categoria separada no relatório quando ela tem **≥3 respondentes**. Categorias com <3 são **agrupadas com vizinhas na hierarquia** até o bloco somar ≥3, pela regra de partição coerência-primeiro (algoritmo em §3.6 + `ANONYMITY.md` §3.5). Auto-avaliação (`self`) é exceção estrutural: sempre aparece separada, mesmo com 1 respondente, e nunca é destino nem origem de agrupamento.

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
- Link "Esqueci minha senha" → `/esqueci-senha` (M0044).
- Sem opção de auto-cadastro — usuários são criados pelo admin.

#### Esqueci minha senha (`/esqueci-senha`) e redefinição (`/redefinir-senha?token=...`)
- O usuário informa o e-mail. A resposta é sempre a mesma, exista a conta ou não: "Se houver uma conta ativa com esse e-mail, enviamos um link…". O e-mail sai depois da resposta.
- Quem já tem senha recebe um link de **1 hora**, de uso único; um pedido novo invalida o anterior. Quem ainda não criou senha recebe um link novo de onboarding (72h). O `super_admin` não usa este fluxo (só via SQL).
- Abrir o link só valida. A senha muda ao enviar o formulário (mesmas regras de senha do onboarding). Depois: e-mail "sua senha foi alterada" e volta para `/login` com o banner "Senha definida". Sem login automático.
- Limites: por IP e por e-mail. Sessões abertas com a senha antiga, em qualquer aparelho, caem em até 5 minutos. Detalhes em `ANONYMITY.md` §3.8.1.

#### Sessão
- O login vale **12 horas contadas da entrada**, com ou sem atividade (decisão 09/12/2026: um dia de trabalho, para ninguém ser derrubado no meio de várias avaliações).
- A cada 5 minutos a sessão é reconferida: se a conta foi desativada, mudou de papel ou teve a senha trocada, a sessão termina e a pessoa volta ao login.
- Depois do login, a pessoa volta para a página que tentou abrir, desde que seja uma página do próprio Sonar; qualquer outro destino é ignorado e ela vai para o início.

#### Onboarding (`/onboarding?token=...`)
- Acessada via link enviado por e-mail no cadastro do colaborador (§3.1); o admin pode reenviar pelo botão "Reenviar onboarding". Quem ainda não concluiu o onboarding pode participar de ciclos normalmente (como avaliado ou avaliador) — só não consegue entrar até definir a senha.
- Mostra: nome e email pré-preenchidos (do token), campo "criar senha", campo "confirmar senha".
- Após submeter, é redirecionado pra `/login` com banner "Senha definida. Faça login com sua nova senha." **Sem auto-login** (decisão M0012-app B): o member redigita a nova senha na tela real de login, o que (a) deixa a senha gravada no password manager do navegador, (b) reforça o hábito de uso da própria credencial, (c) evita 1 caminho de redirecionamento extra que dobraria a complexidade da auth pré-sessão.
- Mesmo link/fluxo se o usuário **já tem** conta (apenas vai direto pro login) — sem revelar status de cadastro pra observadores de e-mail.

### 2.2 Área autenticada (todos os usuários)

#### Dashboard (`/dashboard`)
A tela inicial do member após login (admins chegam em `/admin`, cuja home mostra as mesmas seções de participante — admin também avalia e é avaliado). Seções colapsáveis, cada uma com contador no título:

- **Devolutivas** (aparece só para quem é responsável pelo feedback de alguém, M0042; também na home do admin): uma linha por pessoa, com cargo, ciclo, a data em que a pessoa lê o próprio relatório (ou "liberado por você em DD/MM") e o status. Com o ciclo encerrado, "Abrir relatório" leva a `/devolutivas/[cycle_id]/[evaluatee_id]`: o mesmo relatório que a pessoa vai ver, com um aviso de que "você" no texto se refere a ela, e PDF. Quem ficou sem quórum também tem link ("Abrir devolutiva"): a página mostra o aviso de que não houve relatório.
  - **Liberar antes da data** (pedido da diretoria de 21/12/2026, M0047): com o ciclo encerrado e a data de liberação ainda no futuro, a página traz o painel "Liberar o relatório antes da data", com o botão "Liberar relatório para {nome}". O clique pede confirmação e **não se desfaz**; a pessoa recebe o e-mail de resultados na hora e passa a ler o próprio relatório. Sem quórum o botão é "Liberar aviso": não há relatório, e o que a pessoa passa a ver antes da data é que não houve. Depois da liberação, o painel vira "Relatório liberado em DD/MM". Só o responsável pelo feedback daquela pessoa libera; o admin não tem o botão para quem ele não é responsável, e o banco recusa qualquer outro (`ANONYMITY.md` §3.15). Se o e-mail falhar, a liberação vale e a tela pede ao responsável que avise a pessoa.
- **Meus relatórios** (aberta por padrão): ciclos em que o member é avaliado, com status qualitativo — "Em andamento" (ciclo aberto, ainda sem relatório), "Disponível em DD/MM ou antes" (encerrado, antes da data de liberação, M0041; "ou antes" porque o responsável pelo feedback pode liberar depois da devolutiva, M0047), "Relatório disponível" (encerrado com quórum; link pra `/relatorio/[cycle_id]`) ou "Quórum insuficiente" (encerrado sem o mínimo de respondentes — por design, sem relatório). Nunca mostra contagem de quem respondeu. Antes da liberação, a página do relatório mostra "Seu relatório fica disponível em DD/MM, ou antes".
- **Avaliações pendentes** (aberta quando há pendência): uma linha por avaliação a responder dentro da janela — avaliado (ou "Autoavaliação"), ciclo, prazo (`response_window_end`) e botão "Responder" (`/avaliar/[assignment_id]`).
- **Histórico de avaliações**: o que o member já respondeu, agrupado por ciclo.

V1 **sem gráfico de linha temporal** nem comparação entre ciclos (§4).

#### Responder pesquisa (`/avaliar/[assignment_id]`)
- **Aviso de single-session no topo** (banner informativo, semantic neutral/info): "Esta pesquisa tem **N perguntas** e leva cerca de **M minutos**. Responda em uma sessão — **não é possível salvar para continuar depois**. Se você fechar o navegador antes de enviar, o progresso é perdido." Ver §3.11 pra arquitetura.
- **`beforeunload` warning** no JS: se há respostas não enviadas e o user tenta fechar a aba/recarregar, o browser pergunta "Sair? Você tem respostas não enviadas." (mensagem default do browser — o JS apenas dispara o gatilho).
- **Introdução com declaração** (decisão 14/12/2026): antes das perguntas, a pessoa vê quem avalia (nome, cargo congelado no ciclo e e-mail; na autoavaliação, o próprio nome e cargo), o período avaliado e o propósito do ciclo em letras grandes, além do número de perguntas e do prazo. As perguntas só abrem depois de marcar **"Declaro que li e entendi o período avaliado e o propósito desta avaliação."** A declaração vive só na tela: não é gravada, não vai ao servidor e não entra em log (`src/lib/evaluations/intro.ts`), então não cria nenhum registro que ligue a pessoa à avaliação. Recarregar a página volta à introdução, do mesmo jeito que descarta respostas não enviadas. Num ciclo sem propósito (iniciado antes de ele ser obrigatório), a declaração cita só o período.
- **Cabeçalho fixo** (decisão 14/12/2026): nome do avaliado, cargo congelado no ciclo (M0040) e período avaliado, com o mesmo destaque, visíveis em todas as perguntas. Abaixo, em texto menor, o ciclo, o papel e o e-mail do avaliado. Na autoavaliação, o rótulo é "Autoavaliação" e aparecem o nome e o cargo da própria pessoa. (Até 14/12/2026 o período era uma linha pequena acima do nome.)
- Bloco com o **propósito** do ciclo (para consulta durante as respostas) e o prazo.
- Lista de perguntas, agrupadas por seção. Member pode **navegar livremente entre perguntas e alterar respostas anteriores** dentro da sessão (estado em memória React, zero escrita no banco antes do submit final — §3.11). Trocar de seção ("Próxima", "Anterior" ou as abas) leva a tela para o título da seção que abriu.
- Cada pergunta tem o componente Likert 1-5 (do design system).
- Quando a pergunta tem interpretação (M0039), um "Como interpretar esta pergunta" recolhido aparece logo abaixo do texto; abre com um clique.
- **Comentário por pergunta** (modelo C1, somente nas perguntas com `questions.supports_comment = true`): logo abaixo da pergunta, campo de texto livre. Opcional por padrão; **obrigatório** quando o ciclo tem `comments_required = true` (ver §3.5).
- **Comentário por seção** (M0046, decisão 14/12/2026): no fim de cada seção, depois das perguntas, um campo de texto livre sobre a seção como um todo. Opcional ou **obrigatório**, conforme a configuração do ciclo (§3.5); nos ciclos iniciados antes da M0046 o campo não existe. Tem o mesmo limite de 999 caracteres, o mesmo contador, a mesma orientação e passa pelo mesmo filtro dos comentários por pergunta; repetir aqui o comentário de uma pergunta conta como texto repetido. Com o campo obrigatório, a seção só fica completa com ele preenchido, e a introdução avisa disso antes de a pessoa começar.
- **Ícone de informação ao lado de cada campo de comentário** com tooltip "Boas práticas pra preservar seu anonimato". O tooltip expande pra modal/popover com dois recursos:
  1. **Lista de boas práticas**: evite bordões pessoais, expressões idiomáticas regionais, referências a eventos específicos identificáveis, frases que você sabe que são suas marca registrada.
  2. **Botão "Copiar prompt de normalização"**: copia pro clipboard um prompt pronto pra o usuário levar ao Claude/ChatGPT dele e normalizar o próprio texto antes de colar. Texto do prompt:
     > "Reescreva o texto a seguir preservando o feedback factual, mas removendo: bordões pessoais, referências a eventos específicos identificáveis, expressões idiomáticas regionais, e qualquer detalhe que possa identificar o autor. Mantenha o conteúdo objetivo. Texto: [texto do usuário]"
  Esta escolha é deliberada: a plataforma não chama IA por conta própria (custo + dependência no caminho crítico de submissão), mas empodera o usuário a fazer isso por si.
- **Autoavaliação identificada** (decisão 07/12/2026, M0038 — `ANONYMITY.md` §3.14): na autoavaliação, o aviso de anonimato dá lugar a um aviso de que ela é identificada (notas e comentários aparecem no relatório, lido pelo avaliado, pelo responsável pelo feedback e pela administração). O banner de risco por estilo de escrita e o ícone de orientação com o prompt de normalização não aparecem nela. Nos ciclos criados antes da M0038, o aviso diz que os comentários aparecem só para o avaliado.
- **Filtro de comentários** (decisão 07/12/2026, item 5): todo comentário preenchido passa por uma verificação de qualidade, a mesma no navegador e no servidor (`src/lib/evaluations/comment-quality.ts`). São recusados: menos de 20 caracteres; a mesma letra 5 ou mais vezes seguidas (números e pontuação repetidos passam); trecho repetido; palavra que é uma sequência de teclado ("asdf") ou que contém 5 teclas vizinhas; palavra de 6 ou mais letras sem vogal (siglas em maiúsculas e abreviações curtas, como "html" ou "cnpj", passam); texto com poucas letras diferentes ou repetitivo demais (complexidade Lempel-Ziv); e comentário igual ao de outra pergunta. As regras foram afrouxadas em 09/12/2026, porque a primeira calibragem recusava texto comum de trabalho ("PDFs", "CRMs", links, números grandes, nomes próprios). Quando a recusa é por sequência de letras, a mensagem cita a palavra não reconhecida. O campo trava em 999 caracteres, com um contador abaixo (o servidor aceita até 1000, então o tamanho nunca reprova um comentário que a tela deixou escrever). O aviso aparece ao vivo no campo e o envio fica bloqueado até a correção, sem apagar nada da tela. O texto recusado não é registrado em lugar nenhum. O placeholder e o "?" de orientação trazem o guia "comportamento observado → impacto → sugestão" (`COMMENTS_RISK.md`).
- **Aviso de anonimato** (decisão 14/12/2026): além de como as respostas são gravadas, diz quem lê o relatório (a pessoa avaliada, o responsável pelo feedback dela e a administração) e que o responsável pode ser também um dos avaliadores, caso em que o relatório só existe com 2 respostas além da dele. O responsável, quando avalia, vê este mesmo aviso: é um avaliador anônimo como os demais.
- **Quando comentários são obrigatórios**: exibir banner em destaque no topo da página com cor de alerta (semantic warning/danger), texto explícito ("Comentários obrigatórios neste ciclo aumentam o risco de identificação por estilo de escrita. Saiba mais."), e link pra `docs/COMMENTS_RISK.md` no repositório.
- Botão "Enviar avaliação" — submete tudo de uma vez. Sem salvar rascunho na V1 (V1.1 considera).
- **O envio nunca perde respostas** (decisão 07/12/2026): as respostas só saem da tela depois que o servidor confirma que estão gravadas. Sessão expirada, queda de rede, erro do servidor ou um deploy no meio do preenchimento mostram uma mensagem abaixo do botão e mantêm o formulário como está; na sessão expirada, a mensagem traz um link para entrar de novo em outra aba. Reenviar é seguro: se a primeira tentativa chegou a gravar, a segunda responde "já enviada" e leva ao dashboard. As respostas só se perdem quando a pessoa sai da página sem enviar: fechar a aba ou o navegador, recarregar, ou ir para outra página (do Sonar ou de fora). Ao fechar ou recarregar, o navegador pede confirmação; os links internos (logo, menu) não pedem.
- Após enviar, redireciona pra dashboard com toast "Avaliação enviada com sucesso. Obrigado." O admin vê a mesma confirmação na home `/admin`, para onde o proxy o leva.

#### Meu relatório (`/relatorio/[cycle_id]`)
Aparece apenas quando o ciclo terminou e há respondentes suficientes (ver `ANONYMITY.md` §3.5).

- Cabeçalho: nome do ciclo, período.
- **Ordem orientada a desenvolvimento** (item 8a, decisão 07/12/2026). O relatório abre pelo que ajuda a pessoa a se desenvolver e deixa o número para o fim. A mesma ordem vale para a tela do avaliado, a área Devolutivas do responsável e o PDF:
  1. **"Como ler este relatório"**, aberto a cada visita e fechado com um clique (texto único em `src/lib/reports/reading-guide.ts`, também no PDF); traz o link para `/docs/uso-administrativo`;
  2. aviso de poucos respondentes, quando houver;
  3. **Destaques** (`src/lib/reports/highlights.ts`), lidos das médias dos avaliadores por pergunta, que o relatório já mostra:
     - **Pontos fortes:** as 3 perguntas com as maiores médias;
     - **Oportunidades:** as 3 com as menores médias. Com menos de 6 perguntas respondidas, os pontos fortes ficam com a metade de cima e as oportunidades com o resto, e nenhuma pergunta aparece nas duas listas. Uma oportunidade precisa ficar abaixo de todos os pontos fortes; se todas as médias forem iguais, não há oportunidade a apontar;
     - **Sua visão e a do grupo: convergências** (pedido da diretoria de 21/12/2026): as perguntas em que a autoavaliação ficou a até meio ponto da média dos avaliadores. Mostra a contagem ("Em 7 de 12 perguntas…") e as 3 mais próximas, com as duas notas. A contagem vem primeiro porque, com poucos avaliadores, muitas perguntas empatam na mesma distância. Some quando não há autoavaliação;
     - **Sua visão e a do grupo: divergências:** as 3 perguntas em que a autoavaliação mais se afastou da média dos avaliadores, só acima de meio ponto (o mesmo limite de 10 pontos em 0–100 do rótulo da nota final). Convergência e divergência são complementares: toda pergunta com autoavaliação está em uma das duas, nunca nas duas. Some quando não há autoavaliação;
     - empates seguem a ordem do relatório; o filtro por grupo de avaliadores não muda os destaques;
  4. **Detalhamento:** composição ("Você foi avaliado por"), filtro por grupo, radar e o detalhamento por seção e pergunta descritos abaixo;
  5. **Resultado geral**, em cartões menores: nota final (0–100, sem a autoavaliação), autoavaliação e o rótulo de percepção; depois, a legenda da escala.
- **Gráfico radar**: cada eixo é uma seção (Comportamental, Técnica, etc.). A **nota média geral** de cada seção é calculada **somente sobre respondentes não-self** — a autoavaliação (`self`) **nunca** entra no overall. Isso segue a prática padrão de 360: o valor do relatório está no *contraste* self × demais, não num número que mistura os dois (e blendar self no overall reintroduziria assimetria entre avaliados com nº de avaliadores diferente). A autoavaliação aparece como **série sobreposta separada** no radar, permitindo a comparação visual self × demais. (Decisão 2026-06-09 — proposta de "peso fixo da autoavaliação" no overall foi avaliada e descartada por contrariar o padrão de 360; reabrir só se um cliente exigir, mantendo as duas visualizações como alternativa.) **Fundamentação:** Atwater & Yammarino (1998) e Smither, London & Reilly (2005) tratam o gap self × demais como sinal diagnóstico (não ruído a diluir); Bracken, Rose & Church (2016) recomendam explicitamente que a autoavaliação **não** entre no overall scoring; e a convenção de mercado converge (Culture Amp, Spidergap computam "All without Self"). Pesquisa completa de 2026-06-09.
- **Por seção**: bloco expansível mostrando, dentro da seção:
  - Nota média geral (somente respondentes não-self — `self` nunca entra no cálculo)
  - Notas por categoria (liderado/par/líder/gestor + customizadas) **conforme regra de agrupamento** (§3.6 + `ANONYMITY.md` §3.5). Categorias com <3 respondentes são agrupadas com vizinhas na hierarquia; o bucket exibe a **composição completa** do pool (ex.: "Líderes + Gestores"), ordenada por `hierarchy_level`.
  - Autoavaliação (`self`) sempre destacada separadamente, mesmo com 1 respondente (exceção estrutural — o avaliado já sabe o que respondeu).
- **Por pergunta**: detalhamento por pergunta individual com a nota média. (A contagem de respostas por nota nunca foi exibida; até 14/12/2026 ela acompanhava os dados do relatório até o navegador, e foi retirada.)
- **Comentários por pergunta** (nas perguntas com `supports_comment`, modelo C1): comentários textuais embaralhados (ver `ANONYMITY.md` §3.4), exibidos dentro do bloco da pergunta correspondente, rotulados pelo bucket de origem (mesma regra de agrupamento das notas). Não existe comentário final.
- **Comentários sobre a seção** (M0046, decisão 14/12/2026): o que os respondentes escreveram no fim de cada seção, sobre a seção como um todo, aparece no fim do bloco da seção, depois das perguntas, na tela e no PDF. Valem as regras dos comentários por pergunta: os dos avaliadores são anônimos e seguem o filtro por grupo; o da autoavaliação aparece rotulado e à parte, só para quem pode vê-lo. Uma seção sem comentários não mostra o bloco, e esses comentários não entram em nenhuma média nem na nota final.
- **Interpretação da pergunta** (M0039): quando a pergunta tem, aparece recolhida abaixo dela no relatório; no PDF, em texto menor logo depois da pergunta.
- **Comentário da autoavaliação** (M0038): aparece no bloco da pergunta, rotulado "Comentário da autoavaliação" e separado dos comentários anônimos, no relatório e no PDF. Nos ciclos criados antes da M0038, só o próprio avaliado o vê (`ANONYMITY.md` §3.14).
- Botão "Baixar PDF": gera o relatório em PDF, na mesma ordem, atrás de um **prefácio** (decisão 14/12/2026). Capa → prefácio → aviso de poucos respondentes e destaques → detalhes da pesquisa (composição) → médias por seção e detalhamento → resultado geral. O prefácio traz o período avaliado, o propósito do ciclo e o "Como ler este relatório"; nada nele vem das respostas, para o leitor ter o contexto antes de qualquer número. Num ciclo sem propósito (iniciado antes de ele ser obrigatório), o bloco do propósito não aparece.

#### Configurações (`/configuracoes`)
- **Conta**: alterar senha (pede a senha atual). Depois de alterar, a pessoa sai do Sonar e entra de novo com a senha nova; as sessões abertas em outros aparelhos caem em até 5 minutos. O e-mail é fixo: nem a pessoa nem o admin da empresa o alteram.
- **Aparência**: switch tema claro/escuro.

### 2.3 Área administrativa (apenas admin)

Acesso via item de menu visível apenas pra usuários com papel `admin`.

#### Cadastro de colaboradores (`/admin/colaboradores`)
- Lista de colaboradores cadastrados (nome, email, papel, status de onboarding), com busca e filtro de inativos. Cargo e líder direto aparecem abaixo do nome.
- Botão "Cadastrar novo": nome + email, mais **cargo** e **líder direto**, opcionais (M0040, decisão 07/12/2026). O colaborador é criado como `member` (a promoção a admin é uma ação à parte, exclusiva do `super_admin`: ver "Tornar administrador" abaixo) e **recebe o e-mail de onboarding na hora** (§3.1). O líder é escolhido entre as pessoas ativas da empresa e nunca é a própria pessoa; o banco garante as duas coisas.
- Botão "Importar": upload de planilha Excel (`.xlsx`, modelo baixável com as colunas Nome, E-mail, Cargo e E-mail do líder direto; as duas últimas são opcionais, e o modelo antigo, só com Nome e E-mail, continua aceito). Regras (decisão 08/12/2026):
  - e-mail novo → cadastra como membro pendente, respeitando o limite de usuários (§3.9);
  - e-mail já cadastrado na empresa → **atualiza** nome, cargo e líder; cargo ou líder em branco mantêm o valor atual;
  - o líder é indicado pelo e-mail e precisa estar na empresa ou na própria planilha; é vinculado numa segunda passada, depois que todos existem;
  - o admin não altera administradores pela importação (só o `super_admin`);
  - tudo ou nada: qualquer linha com problema cancela a importação inteira, e a lista de problemas volta por linha.
- **Cargo congelado por ciclo** (M0040): na ativação, o cargo atual de cada avaliado é copiado para `cycle_evaluatees`. A introdução e o cabeçalho da avaliação, o relatório e o PDF usam essa cópia, então mudar o cargo depois não altera um ciclo já iniciado. A Tela 6 do wizard avisa, sem bloquear, quem está sem cargo.
- Cada colaborador tem ação "Editar" e "Desativar" (não deletar — preserva histórico).
- **O e-mail não é editável pelo admin** (decisão 09/12/2026): ele é o login e o destino do "Esqueci minha senha", então quem pudesse trocá-lo poderia entrar como a pessoa (`ANONYMITY.md` §3.8.1). O campo aparece somente leitura. E-mail errado: desativar o cadastro e criar outro, ou pedir ao suporte (`super_admin`, que altera com registro na trilha).
- **Administradores na lista**: o admin da empresa edita só o **cargo** e o **líder direto** de um administrador, inclusive os próprios (botão "Editar cargo"), para que um admin avaliado tenha cargo no ciclo. Nome, e-mail, ativação e reenvio de onboarding de administradores continuam com o `super_admin`; a importação por planilha também não altera administradores.
- **Tornar administrador** (pedido da diretoria de 21/12/2026): na linha de um colaborador ativo, o `super_admin` vê o botão "Tornar admin", com confirmação. O admin da empresa não vê o botão e a ação recusa qualquer outro papel. Uma empresa pode ter vários administradores. Cada promoção gera a linha `account.admin_granted` na trilha externa (quem promoveu, quem foi promovido, empresa). A pessoa promovida precisa entrar de novo: a sessão aberta é encerrada em até 5 minutos, porque o papel mudou. O que ela passa a ler segue as regras de qualquer admin, calculadas na leitura: os relatórios de quem ela avaliou continuam fechados para ela (`ANONYMITY.md` §3.13). Não há rebaixamento pela tela.

#### Categorias de avaliadores (`/admin/evaluator-role-categories`)

CRUD das `evaluator_role_categories` da empresa. As 6 de sistema (`self`/`feedback_owner`/`subordinate`/`peer`/`leader`/`manager`) aparecem como read-only — admin pode renomear o `display_name` (tradução, ajuste vocabular), mas não pode deletar nem alterar `slug`/`hierarchy_level`. `feedback_owner` é a avaliação identificada do responsável pelo feedback (M0043), usada só pelos ciclos iniciados antes de 14/12/2026; ciclos novos não a usam. Admin pode criar categorias customizadas inserindo no espaço entre os defaults (level=15 entre subordinate e peer, level=25 entre peer e leader, etc) ou acima do topo (level=50). Customizadas podem ser soft-deletadas (`is_deleted=true`); ciclos antigos preservam o `display_name`. UI: tabela ordenada por `hierarchy_level` com indicador visual do gap disponível pra inserção.


#### Escalas (`/admin/escalas`)

CRUD das `scales` da empresa — os conjuntos de 5 rótulos usados no Likert das pesquisas. As 3 system ("Concordância", "Frequência", "Satisfação") aparecem **view-only** (não dá pra editar, arquivar nem deletar). Admin cria escalas customizadas (nome + 5 rótulos, do menor ao maior) e pode editá-las/arquivá-las (soft-delete via `is_active`); ciclos que já congelaram uma escala continuam funcionando mesmo se ela for arquivada. A tabela mostra, por escala, o nome + os 5 rótulos (como chips) + origem (Sistema/Manual) + status. Qual escala cada ciclo usa é escolhido na Tela 1 do wizard.

#### Criar ciclo de avaliação (`/admin/ciclos/novo`)
Wizard de **6 telas**, navegação linear com indicador de progresso (stepper do design system).

**Tela 1 — Dados básicos**
- Nome do ciclo
- **Propósito do ciclo** (`cycles.description`; antes "Descrição", renomeado em 07/12/2026, item 8b): para que serve o ciclo. **Obrigatório** desde 14/12/2026, até 500 caracteres: vai no convite e abre cada avaliação, onde o respondente declara que o leu. A Tela 1 não salva sem ele; num rascunho salvo antes da regra, a Tela 6 e a ativação pedem o preenchimento. A coluna continua aceitando vazio, para os ciclos já iniciados.
- Período de avaliação (data início + data fim)
- **Liberação do relatório ao avaliado** (`cycles.report_release_at`, M0041 — decisão 07/12/2026): data em que o avaliado passa a ler o próprio relatório. O admin escolhe **quantos dias depois do fim da janela de resposta** ela cai: de 1 a 30, padrão 14 (decisão 09/12/2026). A Tela 1 mostra a data resultante, que acompanha a janela: mudar o fim da janela move a liberação junto. (Até 09/12 o campo era uma data livre, que ficava parada quando a janela mudava.) **Depois que o ciclo é iniciado, a data não muda mais.** Entre o encerramento e a data, só a administração e o responsável pelo feedback leem os relatórios (para preparar a devolutiva). **O responsável pode liberar o relatório de um avaliado antes da data**, depois da conversa (M0047, decisão 22/12/2026); a data do ciclo continua a mesma e vale para quem não for liberado. A liberação é checada na leitura, então acontece no horário mesmo se o cron falhar. Ver `ANONYMITY.md` §3.15.
- **Escala de resposta**: select com as escalas ativas da empresa (default: "Concordância"), com **prévia ao vivo** dos 5 rótulos como aparecerão em cada pergunta. A escala é congelada no ciclo ao iniciar (`cycles.scale_id` → `scale_name`/`scale_labels`; ver `ANONYMITY.md` §3.12).
- **Autoavaliação** (`cycles.has_self_assessment`, default: true): toggle **único do ciclo** — não é por colaborador (M0016). Quando ligado, a ativação cria automaticamente 1 assignment de self por avaliado (`populate_cycle_self_assignments`); quando desligado, nenhuma autoavaliação é gerada e qualquer INSERT manual de self-pair é rejeitado por trigger (`validate_cycle_assignment`).
- **Configuração de comentários** (modelo C1):
  - Quais perguntas aceitam comentário é decidido **por pergunta** no pool (`questions.supports_comment`, M0014), não aqui.
  - Toggle **"Comentários obrigatórios por pergunta"** (`cycles.comments_required`, default: false): quando ligado, toda pergunta com `supports_comment = true` exige comentário; quando desligado, o comentário é opcional.
  - Toggle **"Comentário obrigatório por seção"** (`cycles.section_comments`, M0046, decisão 14/12/2026): todo ciclo novo tem um campo de comentário no fim de cada seção. Ligado, o campo é obrigatório (`'required'`); desligado, aparece como opcional (`'optional'`, o padrão). Os dois toggles são independentes.
  - Quando um dos dois é ativado, exibir banner de alerta explicando que isso aumenta o risco de identificação por estilo de escrita, com link para a página interna `/docs/comments-risk` (espelha `docs/COMMENTS_RISK.md`).
- Botão "Próximo"

**Tela 2 — Vincular colaboradores**
- Lista de todos os colaboradores cadastrados com checkboxes.
- Marcar quais participarão deste ciclo (como avaliados).
- (A autoavaliação é decidida no nível do ciclo, na Tela 1 — não há toggle por colaborador.)
- Botão "Próximo"

**Tela 3 — Categorias participantes**
- Toggle por categoria ativa da empresa (`evaluator_role_categories`), excluindo as estruturais: `self` (governada pelo toggle da Tela 1) e `feedback_owner` (a avaliação identificada do responsável, que só os ciclos iniciados antes de 14/12/2026 têm).
- Apenas as categorias marcadas aparecem como opção de papel na Tela 5.
- Desmarcar uma categoria que já tem avaliadores atribuídos na Tela 5 **remove esses avaliadores do rascunho ao salvar**; a tela avisa quantos são antes. (Até 09/12/2026 eles ficavam no rascunho sem aparecer na Tela 5, e o salvamento da Tela 5 falhava sem saída.)
- Botão "Próximo"

**Tela 4 — Modelo por avaliado**
- Para cada avaliado da Tela 2, um select com os modelos (templates) ativos da empresa. Com um único modelo, ele já vem selecionado; há atalho para aplicar o mesmo modelo a todos.
- Perguntas, seções e modelos **não** são criados dentro do wizard: vivem nas telas próprias de cadastro (`/admin/questions`, `/admin/sections`, `/admin/modelos`) e são congelados no snapshot na ativação.

Botão "Próximo".

**Tela 5 — Atribuir avaliadores**
- Para cada avaliado, definir quem o avalia e em qual papel:
  - Campo de busca + adicionar avaliadores (do cadastro de colaboradores).
  - Cada avaliador vinculado tem select de papel (entre as categorias marcadas na Tela 3).
  - A autoavaliação **não é atribuída aqui** — quando o toggle da Tela 1 está ligado, ela é criada automaticamente na ativação (`populate_cycle_self_assignments`).
- **Sugestões do organograma** (decisão 07/12/2026, item 7; líder direto do cadastro, M0040): na primeira vez que um avaliado aparece na Tela 5, os liderados diretos ativos dele já vêm como avaliadores em "Liderados" e o **líder direto vem como avaliador em "Líderes"** (decisão 14/12/2026: a ativação deixou de criar a avaliação dele, então ele só avalia se estiver na lista). São só sugestões: o que o admin salvou vale sempre. Avisos que **não bloqueiam**: liderados diretos ou o líder direto fora da avaliação da pessoa (no card e no resumo da Tela 6) e as categorias "Liderados" ou "Líderes" não marcadas na Tela 3.
- **Responsável pelo feedback** (M0042, decisão 07/12/2026), obrigatório, um por avaliado: quem lê o relatório desde o encerramento (antes do avaliado) e conduz a devolutiva. Vem sugerido o líder direto (M0040). **Ele pode ser um dos avaliadores da pessoa, anônimo como os demais** (decisão 14/12/2026, M0045): no card, o nome dele aparece marcado na lista de avaliadores. Como ele lê o relatório e conhece as próprias respostas, a resposta dele não conta para os mínimos (`ANONYMITY.md` §3.13). Até 14/12/2026 ele avaliava de forma identificada, numa avaliação que a ativação criava (M0043); os ciclos iniciados assim continuam assim.
- **Validação**:
  - Mínimo de **2 avaliadores não-self** por avaliado (piso de anonimato pra liberar relatório, §3.4), ou **3 quando o responsável pelo feedback é um deles**. A autoavaliação não conta pro mínimo.
  - Avisa visualmente quando o mínimo não é atendido pra um avaliado.
- **Simulação de agrupamento em tempo real** (`ANONYMITY.md §3.6`):
  - Roda o mesmo `simulateGrouping` do worker sobre a configuração atual, já com a regra do responsável: o grupo em que ele está só aparece separado com 3 pessoas além dele.
  - Categoria que **será agrupada** (por ter <3 respondentes) recebe borda amarela mostrando o bucket combinado em que cai: "1 gestor → entra no bucket **Líderes + Gestores**".
  - Total não-self exatamente 2 → cai em **Geral**, com borda laranja e aviso "se ficar <2, será omitido do relatório".
  - Categorias com ≥3 sozinhas ficam neutras — viram bucket próprio.
  - O admin pode prosseguir mesmo com categorias agrupadas — é sinalização, não bloqueio.
- Botão "Revisar e enviar".

**Tela 6 — Revisão e envio**
- Resumo do ciclo (período, número de avaliados, número total de assignments, categorias que serão agrupadas).
- Botão "Iniciar ciclo": ao clicar, sistema:
  1. Cria todos os `cycle_assignments` (avaliador × avaliado × papel × template).
  2. Ativa o ciclo (`draft → active`): triggers congelam o snapshot de perguntas/seções/templates e a escala (`ANONYMITY.md §3.12`), criam as autoavaliações (quando `has_self_assessment`) e a janela de resposta abre em `now()`. **Nenhum papel é congelado pra relatório aqui** — o agrupamento roda uma única vez, no fechamento do ciclo, sobre o conjunto final de respondentes (§3.6; `ANONYMITY.md §3.10`).
  3. Envia e-mail para cada respondente — incluindo:
     - Quem nunca logou: e-mail amigável com link pra `/onboarding?token=...`
     - Quem já logou: e-mail com link pra `/dashboard`
     - O conteúdo do e-mail é **idêntico** nos dois casos (sem revelar status de cadastro).

#### Lista de ciclos (`/admin/ciclos`)
- Tabela com ciclos criados, status (em andamento / encerrado), número de respondentes / total esperado.
- Click leva pra detalhes do ciclo (`/admin/ciclos/[id]`).

#### Detalhes do ciclo (`/admin/ciclos/[id]`)
- Dashboard de acompanhamento — **apenas contagens agregadas, nunca quem respondeu** (decisão 2026-06-10):
  - Quantos assignments concluídos / pendentes no ciclo (sem revelar conteúdo).
  - Para cada avaliado: status agregado ("3 de 5 respostas").
  - O admin **não consegue caracterizar** quais avaliadores já responderam e quais faltam — nem por nome, nem por categoria. Saber quem falta enviesaria o admin (ex.: encerrar o ciclo antes de um avaliador específico responder, ou pressionar alguém individualmente), o que fere o anonimato na prática mesmo sem acesso a conteúdo.
- Ações:
  - "Encerrar ciclo" (manualmente, antes do prazo, ou depois dele se o cron não fechou o ciclo — estado "Aguardando encerramento", §3.10). O encerramento roda o shuffle de fechamento imediatamente — relatórios ficam disponíveis na hora.
  - **Sem "Disparar lembrete agora"** (decisão 2026-06-10): um disparo manual confirmaria ao admin que existe alguém pendente *agora* e o incentivaria a cruzar com observação social. Lembretes são exclusivamente automáticos (cron, a cada 3 dias — §3.10), com o sistema sabendo quem está pendente sem nunca contar ao admin.
  - **Ciclo encerrado** (decisão 2026-06-10, M0033 — reverte o "admin nunca vê conteúdo de relatório" do V1 original):
    - **"Baixar PDF" por avaliado**: o mesmo documento pós-agrupamento que o avaliado baixa (buckets com rótulo + contagem, nunca nomes de avaliadores — o anonimato do avaliador não depende de quem lê o relatório). Indisponível sem quórum (≥2 não-self), mesma regra do relatório.
    - **"Baixar notas (Excel)"**: planilha com nome, e-mail, nº de avaliadores, nota final (0–100), autoavaliação e situação por avaliado. A planilha **carrega dentro dela** a ressalva de uso administrativo (`LIMITS.md` §1) — é exatamente o artefato que convida a decidir por nota, então o aviso viaja no arquivo.
    - **Seção "Devolutivas"** (pedido da diretoria de 21/12/2026, M0047): para cada responsável pelo feedback, "X de Y", quantas das pessoas que ele acompanha já foram liberadas antes da data do ciclo, com o total no rodapé. **Só contagens por responsável, sem o nome dos avaliados.** Y conta todas as pessoas sob responsabilidade dele, com ou sem relatório (para quem ficou sem, o responsável libera o aviso). O texto da seção diz o que o número não é: ele mostra liberações registradas no Sonar, não se a conversa de devolutiva aconteceu. Aparece só em ciclo encerrado que tem data de liberação. O admin acompanha; quem libera é o responsável (`ANONYMITY.md` §3.15).
    - **Exceção para quem avaliou** (decisão 2026-12-07, M0037 — `ANONYMITY.md` §3.13): o admin que avaliou uma pessoa no ciclo não baixa o PDF dela (a página mostra "Você avaliou" no lugar do botão), porque poderia subtrair as próprias respostas do relatório. Na planilha, a linha dessa pessoa continua completa quando houve 3 ou mais avaliadores; com exatamente 2, as notas saem em branco ("Nota oculta: você avaliou esta pessoa"), porque `2 × nota final − a própria nota` daria a nota do outro avaliador. A autoavaliação não conta como "avaliou".
    - Racional da reversão: a organização é destinatária dos resultados (`LIMITS.md` §1 já trata o acesso da empresa como dado); o que o produto protege tecnicamente é a identidade de **quem avaliou**, não o agregado do avaliado perante o admin. Nota honesta: comentários (já embaralhados e sem atribuição) passam a alcançar o admin como parte do relatório — o risco de estilo de escrita (`ANONYMITY.md` §5.1) continua sendo do respondente, com as mesmas orientações na tela de resposta.

---

## 3. Regras de negócio críticas

### 3.1 Cadastro e primeiro contato
**(Reescrito 2026-06-12 — o "cadastro lazy" original foi suplantado pelo M0012-app.)** Cadastrar um colaborador **envia imediatamente o e-mail de onboarding** (link de definição de senha, token single-use com TTL de 72h). Razão da mudança: a conta só fica utilizável após o onboarding, e adiar o convite só empurrava a fricção pro momento do primeiro ciclo; o envio é não-fatal (falha de e-mail não desfaz o cadastro — o admin reenvia pelo botão "Reenviar onboarding"). O e-mail de **ciclo** continua sendo disparado apenas quando o usuário é incluído num ciclo ativado (§3.10).

### 3.2 E-mail unificado pra onboarding e login
O e-mail de notificação de ciclo tem **conteúdo idêntico** pra novos e já cadastrados. O link contém um token que o servidor inspeciona pra decidir o redirecionamento (`/onboarding` ou `/login`). Razão: ver `ANONYMITY.md` §5 — evita vazamento de metadata via observação de padrões de e-mail.

### 3.3 Submissão é única e final
Não há "salvar rascunho" na V1. A pesquisa é respondida em **uma sessão** — estado em memória React, **zero escrita no banco antes do submit final**. Ao clicar "Enviar avaliação", todas as respostas vão de uma vez (transação atômica) pra `pending_submissions` + `cycle_assignments.is_completed = true`. Fechar o navegador antes do submit perde tudo. Razão arquitetural: máximo anonimato — sem `pending_session_id` ou progresso parcial correlacionável a `evaluator_id`. Detalhe completo em §3.11.

### 3.4 Mínimo de respondentes
- **Pra liberar o relatório ao avaliado:** ≥2 respondentes não-self (subordinate/peer/leader/manager + customizadas). Abaixo disso, sem relatório — tela exibe badge "Aguardando avaliações adicionais".
- **Pra exibir uma categoria separada no relatório:** **≥3** respondentes nela. Categorias com <3 são **agrupadas com vizinhas na hierarquia** (§3.6) — a resposta é preservada no agregado, sem revelar a cardinalidade do outlier.
- **Quando o responsável pelo feedback é um dos avaliadores** (decisão 14/12/2026): os dois mínimos são contados sem a resposta dele. O relatório exige 2 respondentes além dele, e o grupo em que ele está só aparece separado com 3 além dele. Ele lê o relatório e poderia descontar as próprias respostas; com a regra, o que sobra é o que qualquer leitor vê (`ANONYMITY.md` §3.13).
- **Autoavaliação (`self`) é exceção estrutural:** sempre aparece separada, mesmo com 1 respondente. O avaliado é o único respondente possível da autoavaliação, ele sabe o que respondeu, e é ele quem lê o relatório — sem vazamento de identidade. `self` **nunca** participa do agrupamento (nem como origem nem como destino).

### 3.5 Comentários (modelo C1)
- **Um comentário por pergunta**, e somente nas perguntas marcadas com `questions.supports_comment = true` (decidido ao cadastrar a pergunta no pool, M0014). Não há comentário final da avaliação inteira — o modelo antigo de 4 toggles + tabela `response_final_comments` foi descartado em favor deste, mais simples (decisão C1).
- **Um comentário por seção** (M0046, decisão 14/12/2026): no fim de cada seção, sobre a seção como um todo. `cycles.section_comments` tem três valores: `'off'` (sem campo; todos os ciclos iniciados antes da M0046), `'optional'` (o campo existe e pode ficar vazio; padrão dos ciclos novos) e `'required'`. A Tela 1 escolhe entre os dois últimos. No banco, o comentário de seção é uma linha de `pending_submissions` e depois de `responses` com a seção e o texto, sem nota: as mesmas tabelas e as mesmas regras de anonimato e de leitura dos comentários por pergunta (`ANONYMITY.md` §3.1, §3.4). No relatório, aparece no fim do bloco da seção.
- Para os comentários por pergunta, o ciclo tem o toggle `cycles.comments_required` (default: false): quando true, toda pergunta com `supports_comment = true` exige comentário; quando false, o comentário é opcional. É independente do flag por pergunta — uma pergunta `supports_comment = false` nunca mostra campo, mesmo com `comments_required = true`.
- **Quando `comments_required` ou o comentário obrigatório por seção é ativado no wizard**, o sistema mostra aviso em destaque com cor de alerta, linkando pra página interna `/docs/comments-risk` (espelha `docs/COMMENTS_RISK.md`). O mesmo aviso aparece pro respondente no topo da tela de pesquisa.
- Comentários (em `responses.comment`) são embaralhados pelo worker ao gravar em `responses` e re-embaralhados na exibição do relatório.
- A regra de agrupamento de classes (§3.6) se aplica também aos comentários — quando uma classe é agregada, seus comentários entram em "Feedback geral".
- Cada campo de comentário na tela de resposta tem ícone de orientação ao lado (ver §2.2) com boas práticas e prompt copiável pra normalização externa via IA.

### 3.6 Agrupamento de classes no relatório

A regra é aplicada **pelo worker de shuffle** (cron diário, ver §3.10) ao processar `pending_submissions` antes de gravar em `responses` — **não** é congelada no "Iniciar ciclo". Single source of truth: `responses.evaluator_role`, gravado pelo worker já pós-agrupamento.

Razão arquitetural: snapshot imutável (`cycle_snapshot_*`) + agrupamento aplicado em tempo de shuffle tornam um `effective_role_for_report` em `cycle_assignments` redundante. A regra usa `hierarchy_level` da entidade `evaluator_role_categories` (per-empresa, ver §1 "Hierarquia de papéis") pra decidir os trechos contíguos da partição.

**Algoritmo (resumo):** como uma resposta só pode ser agrupada com vizinhos adjacentes na hierarquia, todo bucket é um **trecho contíguo** das categorias ordenadas por `hierarchy_level`. A regra parte a linha de categorias não-self em trechos contíguos onde **cada trecho soma ≥3 respondentes**, escolhendo a partição **mais coerente** (menor span de hierarquia dentro de um bucket), depois a mais resolvida (mais buckets), depois menor span total. `self` é exceção estrutural: bucket próprio, count 1, nunca agrupado, fora do piso. Total de **anônimos** == 2 cai em "Geral"; < 2 suprime o relatório. Quando o responsável pelo feedback é um dos avaliadores, esses totais e o piso do trecho em que ele está são contados sem a resposta dele (decisão 14/12/2026). Nos ciclos iniciados antes disso, a avaliação do responsável é identificada (`feedback_owner`, M0043) e é outra exceção estrutural, fora do piso.

> **Algoritmo exato, racional e modelo de ameaça: `docs/ANONYMITY.md §3.5` (source of truth).** O mesmo código puro (`src/lib/anonymity/grouping.ts`, `simulateGrouping`) roda no worker de shuffle e no preview do wizard — não há reimplementação aqui.

**Cenários ilustrativos** (níveis liderados=10, pares=20, líderes=30, gestores=40):

| Cenário | Composição | Resultado no relatório |
|---|---|---|
| **α** | 3 pares + 2 líderes + 1 gestor + self | Pares(3) fica puro; líderes(2)+gestor(1) fecham ≥3 juntos. → **Self / Pares (3) / Líderes + Gestores (3)** |
| **β** | 2 liderados + 2 pares + 2 líderes + 2 gestores | Split contíguo mais apertado (abaixo × acima). → **Liderados + Pares (4) / Líderes + Gestores (4)** |
| **γ** | 3 liderados + 3 pares + 3 líderes + 3 gestores | Todos ≥3 → quatro buckets separados. → **Liderados (3) / Pares (3) / Líderes (3) / Gestores (3)** |
| **δ** | 3 liderados + 2 pares + 1 líder + 2 gestores | Coerência prefere o split apertado a isolar Liderados num blend largo. → **Liderados + Pares (5) / Líderes + Gestores (3)** |
| **ε** | 1 de cada (liderado/par/líder/gestor) + self | Dados ralos: nenhum trecho contíguo soma ≥3 exceto a linha inteira. → **Self / Liderados + Pares + Líderes + Gestores (4)** |
| **ζ** | 1 par + self apenas | Total não-self=1, abaixo do mínimo. → **Relatório não gerado**, badge "Aguardando avaliações adicionais" (§3.4). |

**Edge cases:**

- **Nome do bucket combinado:** lista **todas** as categorias do pool (ex.: "Líderes + Gestores"), ordenadas por `hierarchy_level`. Revela a *composição* (metadado), não as *respostas* — honestidade sobre a origem do feedback, com a resposta individual protegida pelo piso ≥3. Detalhe, trade-off de cardinalidade e histórico da decisão (emenda 2026-05-28; troca pro modelo de partição 2026-06-05): `ANONYMITY.md §3.5`.
- **"Geral" como bucket sintético:** valor literal `'general'` em `responses.evaluator_role`, sem row correspondente em `evaluator_role_categories`. UI hardcoda o `display_name` "Geral" pra esse slug.

### 3.7 Relatório só disponível após ciclo encerrado
Mesmo que todas as respostas cheguem antes do prazo, o relatório só é gerado após o encerramento do ciclo. Razão: o agrupamento de classes (§3.6) é finalizado **uma única vez, no fechamento**, sobre o conjunto final de respondentes (decisão 2026-06-09) — enquanto o ciclo está ativo as respostas ficam em `pending_submissions` e não existe relatório, nem parcial (`ANONYMITY.md §3.10`).

### 3.8 Suspensão de empresa (`is_active = false`)

Quando uma empresa está suspensa por inadimplência:

- **`admin` da empresa**: NÃO consegue logar. Vê mensagem clara pedindo contato com Serraggio.
- **`member` da empresa**: LOGA normalmente. Pode responder pesquisas em andamento. Pode ver relatórios disponíveis.
- **Criação de novos ciclos**: bloqueada (rota faz `assertCompanyActive`).
- **Ciclos em andamento**: fluem normalmente. Worker de shuffle continua processando.
- **`super_admin` (Serraggio)**: sempre acessa, inclusive empresas suspensas, pra investigar/conversar.

Filosofia: a suspensão não pune os colaboradores do cliente atrasado. Ela só dificulta a vida do admin, que é quem fala com Serraggio. Dados ficam intactos durante a suspensão.

### 3.9 Limite de usuários por empresa

Cada empresa tem `max_users` definido no momento da ativação pelo super_admin. Tentativa de cadastrar usuário ativo além do limite resulta em erro com mensagem: "Limite de usuários atingido. Entre em contato com Serraggio para aumentar a quantidade contratada."

Enforcement em duas camadas:
- **Aplicação**: a importação por planilha (`.xlsx`) confere as vagas restantes antes de gravar e cancela tudo se as pessoas novas não couberem; o cadastro individual traduz o erro do trigger numa mensagem clara. (A função `assertCanAddUser` citada aqui antes nunca chegou a ser usada e foi removida na auditoria de 2026-06-11.)
- **Banco**: trigger `BEFORE INSERT ON users` valida `count(*) WHERE company_id = NEW.company_id AND is_active = true < companies.max_users`. Bypass apenas para `super_admin`.

Usuários **pendentes de onboarding contam para o `max_users`**. Um member recém-cadastrado pelo admin é criado `is_active = true` (apenas `onboarding_completed = false` até ele escolher a senha — ver M0011), então o trigger acima já o conta e o limite é enforçado **no cadastro**, não só na ativação. Razão: o pendente é um slot reservado — a decisão administrativa de incluir aquela pessoa já foi tomada; tratá-lo como inexistente até o onboarding permitiria estourar o contrato comercial com cadastros em massa que "não contam ainda". É a postura conservadora que protege o contrato Serraggio × cliente. Nenhuma mudança no trigger M0001 — `WHERE is_active = true` já implementa isso.

Quando o cliente solicita aumento, o super_admin atualiza `max_users` e o sistema registra a mudança em `company_changes` (auditoria).

### 3.10 Estados do ciclo e cron

Ciclos têm 3 estados: **`draft` → `active` → `closed`**, transições **irreversíveis** (defesa em profundidade contra erro humano — voltar de `active` pra `draft` significaria desfazer snapshot + perder respostas já submetidas).

- **`draft`**: admin montando o ciclo. Pode editar tudo — lista de avaliados, atribuições, templates aplicados. Snapshot **ainda não existe**. Admin pode descartar o ciclo (delete) enquanto estiver em `draft`.
- **`active`**: pesquisa em curso. Snapshot foi criado (imutável — `cycle_snapshot_*`, ver `ANONYMITY.md` §3.12). Respondentes podem submeter. Admin **não pode mais** editar a estrutura do ciclo.
  - **Aguardando encerramento** (estado de exibição, não de banco): a janela de resposta terminou, mas o ciclo continua `active` até o cron (logo depois da meia-noite de Brasília) ou o admin encerrá-lo. Ninguém responde mais e ainda não há relatório. O admin vê "Aguardando encerramento" na lista, na home e nos detalhes do ciclo; nos detalhes, um aviso explica que ver esse estado durante o dia significa que o cron não rodou e traz o botão "Encerrar ciclo" em destaque. A comparação é a mesma do `cycle_run_daily()` (`response_window_end <= now()`).
- **`closed`**: pesquisa fechada. Ninguém mais responde. O shuffle de fechamento drena `pending_submissions` → `responses` (no encerramento manual, imediatamente; no fechamento pelo cron, na mesma transação). A administração lê os relatórios a partir daí; cada avaliado passa a ver o próprio relatório na **data de liberação** do ciclo (M0041; ciclos sem data liberam no encerramento), ou antes, quando o responsável pelo feedback dele libera (M0047).

**Dois períodos distintos** (entidade `Ciclo`, §1):
- **Período avaliado** (`evaluation_period_start`/`_end`): sobre qual período o respondente reflete (ex.: Q1 2026, 1/jan–31/mar).
- **Janela de resposta** (`response_window_start`/`_end`): quando o respondente pode submeter (ex.: 5/abr–30/abr).
- Constraints: `evaluation_period_start < evaluation_period_end`, `response_window_start < response_window_end`, e **`response_window_start ≥ evaluation_period_end`** (não responde durante o período avaliado — é retroativo).

UI no admin mostra ambos os períodos explícitos: "Você está criando ciclo Q1 2026 (1/jan–31/mar). Colaboradores terão de 5/abr a 30/abr para responder."

**Ativação é explícita, pelo wizard ("Iniciar ciclo")**: o ciclo vira `active` na hora — expande os assignments, congela snapshot + escala, abre a janela em `now()` e dispara o e-mail inicial. O cron **não auto-ativa drafts** (decisão 2026-06-09, M0029): como um `draft` é sempre wizard-incompleto, auto-ativá-lo ou quebrava o cron (viola `cycles_draft_state_empty_when_active`) ou criava um ciclo `active` sem assignments. A auto-ativação pelo cron existia para janelas de resposta com **início em data futura** (o cron ativava o ciclo quando a data chegava); quando o início passou a ser **travado em "hoje"** na ativação, essa capacidade saiu e a auto-ativação ficou órfã — removida na M0029.

**Cron diário (1×/dia, 03:00 UTC) só fecha:**
- Ciclos `active` com `response_window_end ≤ NOW()` → vira `closed`; o shuffle de fechamento drena o buffer logo após, na mesma transação, e o e-mail de resultados sai pros avaliados em seguida (fora da transação).
- O admin não precisa clicar "fechar".

**Pipeline de e-mail** (Resend; estado real confirmado na auditoria de 2026-06-11/12):
- **Convite do ciclo** (pros avaliadores): quando o ciclo vira `active`. Um e-mail por avaliador distinto, conteúdo idêntico pra novos e existentes. Comunicação pré-ciclo (item 8b): traz o propósito, o período avaliado, o prazo, o escopo de quem recebe (quantas avaliações, se uma é a autoavaliação; as demais anônimas) e dicas de comentário. (Nos ciclos iniciados antes de 14/12/2026 o convite também dizia quantas avaliações eram identificadas, por a pessoa ser responsável pelo feedback.) Nunca nomeia quem será avaliado.
- **Lembretes a cada 3 dias** (pros avaliadores com pendência): throttle por ciclo via `last_reminded_at` (M0027).
- **Relatórios para a devolutiva** (pros RESPONSÁVEIS PELO FEEDBACK, M0042): no encerramento, junto com o aviso de encerramento — quantas pessoas a pessoa tem para devolver, **quantas delas têm relatório** e quantas ficaram sem (sem quórum), a data em que elas leem o próprio relatório e que o responsável pode liberar cada uma antes, na página da devolutiva. Até 22/12/2026 o e-mail dizia que "os relatórios já estão no Sonar" mesmo para quem ficou sem.
- **Lembrete de liberação** (pros RESPONSÁVEIS PELO FEEDBACK, pedido da diretoria de 21/12/2026): às 8h de Brasília, **só nos três dias anteriores à data de liberação** do ciclo (D-3, D-2 e D-1), para o responsável que ainda tem alguém por liberar. Diz a data, quantos dias faltam e quantas pessoas ele ainda não liberou, **sem citar nomes**; conta também quem ficou sem relatório (para essas pessoas o que se libera é o aviso). Quem já liberou todo mundo não recebe nada, e avaliado desativado não conta. Um cron próprio (`/api/cron/feedback-reminders`), separado do cron diário; `cycles.last_feedback_reminder_at` impede um segundo envio no mesmo dia.
- **Aviso de encerramento** (pros AVALIADOS, M0041): quando um ciclo com data de liberação futura encerra — "o ciclo foi encerrado; o resultado da sua avaliação fica disponível em DD/MM, ou antes, se quem conduz a sua devolutiva liberar depois da conversa". Texto neutro (não promete relatório; o quórum só é dito no e-mail de resultados). Idempotente via `cycles.close_notice_sent_at`, como o de resultados.
- **Resultados do ciclo** (pros AVALIADOS): quando o relatório é liberado ao avaliado — na data de liberação (M0041), no encerramento para ciclos sem data (M0035, 2026-06-12), ou **na hora em que o responsável pelo feedback libera antes da data** (M0047; quem foi liberado assim fica fora do envio da data). Duas variantes, decididas pelo quórum de anonimato do §3.4 (≥2 respondentes não-self, a mesma fonte do relatório): "seus resultados estão disponíveis" ou, sem quórum, a versão honesta — ciclo encerrado **sem** relatório, por proteção deliberada do anonimato. Idempotente entre encerramento manual (envia na hora) e cron (retry/backstop) via `cycles.results_notified_at`. O e-mail nunca diz quem nem quantos responderam.
- ~~**E-mail final 24h antes do fim**~~ — **cortado do V1** (decisão 2026-06-12): os lembretes de 3 dias cobrem a cadência; um aviso de véspera entra em V1.1 se o uso real mostrar necessidade.

E-mails **não contêm link de login direto** (token-in-link só pro fluxo de onboarding, M0012). O botão CTA leva pra `/login` → member loga normal → dashboard.

### 3.11 Submissão single-session detalhada

A pesquisa é respondida em **uma sessão**. State da pesquisa (qual pergunta o respondente está, quais já foram respondidas, scores, comentários) vive **exclusivamente no React state** durante a sessão. **Zero escrita no banco antes do submit final.**

**Razão arquitetural (anonimato):** qualquer estado intermediário no banco (rascunho, `pending_session_id`, "última pergunta visitada") cria correlação direta entre respostas parciais e `evaluator_id` — via timing, sessão de auth, ou IP do request. Eliminar o estado intermediário elimina o vínculo. Detalhe em `ANONYMITY.md` §3.9.

**Trade-off (UX):** member que fechar o browser perde tudo e refaz. Mitigações:
- `beforeunload` warning JS: "Você tem respostas não enviadas. Sair perderá todo o progresso. Continuar?"
- Banner informativo no topo ao abrir a pesquisa: "Esta pesquisa tem N perguntas e leva cerca de M minutos. Responda em uma sessão — não é possível salvar para continuar depois."
- Member pode **navegar livremente entre perguntas e alterar respostas anteriores dentro da sessão** (state local permite). Sacrifica progresso entre sessões pra ganhar liberdade total dentro da sessão (decisão E3).

**Submit atômico:** quando member clica "Enviar pesquisa":
1. Transação ACID começa.
2. N rows inseridas em `pending_submissions` (uma por pergunta, com `comment` quando preenchido).
3. `cycle_assignments.is_completed = true`.
4. Transação commit.

Falha em qualquer etapa = nada persistido. Não existe estado meio-submetido.

---

## 4. Fora de escopo do MVP (V1.0)

Estes itens foram considerados e adiados pra V1.1 ou V2:

- **Rascunho de avaliação** (salvar parcial e voltar depois). V1 exige submissão única.
- **Self-nomination** (avaliado escolhe quem o avalia). V1 atribuição é 100% admin.
- **UI de super_admin pra cadastrar empresas**. V1 a Serraggio cadastra direto no banco. UI vem na V1.1.
- **Processamento de pagamento**. V1 faturamento é externo, manual.
- **Substituição de respondente mid-ciclo**. V1 não permite — a estrutura do ciclo (assignments + snapshot) é write-locked na ativação (INVARIANT 4, M0016).
- **Comparação histórica** (entre ciclos diferentes). V1 mostra ciclo isolado.
- **Dashboards analíticos pro admin** (visão consolidada do ciclo todo, médias gerais, etc.). V1 só mostra status de conclusão.
- **PDI / plano de desenvolvimento** vinculado ao relatório. V1 só gera relatório, sem fluxo de ação.
- **Aprovação/moderação de comentários** pelo admin. V1 vai direto pro relatório.
- **Notificações in-app**. V1 só notifica por e-mail.
