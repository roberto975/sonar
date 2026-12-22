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

O ciclo de avaliação envolve **quatro** famílias de tabelas com responsabilidades distintas e disjuntas:

- **`cycle_assignments`**: registra quem deve avaliar quem (`evaluator_id`, `evaluatee_id`, `template_id` apontando pro snapshot do template do avaliado), o papel real configurado pelo admin (`evaluator_role`, **slug único** — sem "original/effective"; a regra de agrupamento é aplicada pelo worker em tempo de shuffle, ver §3.5/§3.10), e o status de conclusão (`is_completed`, único bit de "respondeu sim/não"). Esta tabela **tem identidade**, mas **não tem respostas**, e **não tem progresso parcial** (sem coluna de "última pergunta"). Ela guarda **quando** a avaliação foi concluída (`completed_at`, com hora), que alimenta o histórico do próprio avaliador; esse instante faz parte do limite descrito em §3.11.
- **`pending_submissions`** (buffer): respostas recém-submetidas, antes do shuffle. Campos: `evaluatee_id`, `cycle_id`, `question_snapshot_id`, `evaluator_role` (slug real), `score`, `comment`. **Sem `evaluator_id`, sem `assignment_id`, sem timestamp preciso.** Vive no mesmo banco (Neon) que `responses`, mas é apenas zona temporária; o cron diário (§3.10) lê, embaralha, aplica o agrupamento, e limpa. Acesso é auditado por logs externos (§3.11). Ver §3.3 pra justificativa de Postgres e não Redis.
- **`responses`**: registro permanente. Notas e comentários por pergunta, com o papel **pós-agrupamento** do avaliador (peer/leader/manager/customizada/`'general'`/`'self'`), mas **nunca** com `evaluator_id` nem `assignment_id`. `inserted_at_day` é `DATE` (não timestamp) — só data, sem hora/minuto/segundo (ordem dentro do dia é embaralhada pelo worker e perdida ao gravar). Esta tabela **tem respostas, mas não tem identidade**. Desde a M0046 (14/12/2026) uma linha, aqui e no buffer, tem uma de duas formas, garantidas por CHECK: **resposta de pergunta** (pergunta + nota, com comentário opcional) ou **comentário de seção** (seção + texto, sem nota). As duas formas ficam nas mesmas tabelas de propósito: as regras de quem lê `responses` (§3.13, §3.15, §3.16), a imutabilidade, o papel pós-agrupamento e a data sem hora valem para o comentário de seção sem uma segunda cópia a manter em sincronia.
- **`cycle_snapshot_*`** (`_sections` / `_questions` / `_templates` / `_template_sections`): cópias imutáveis das perguntas/seções/templates congeladas quando o ciclo vira `active`. Responses apontam pra `cycle_snapshot_questions.id` (não `questions.id`) — mesmo se admin renomear a pergunta no pool, a resposta histórica mantém o texto original. Imutabilidade por trigger READ ONLY. Ver §3.12.

As quatro famílias **não compartilham nenhuma chave** que permita reconstruir o vínculo resposta → respondente. `cycle_assignments` diz "X respondeu sim/não"; `responses` diz "alguém de papel pós-agrupamento Y respondeu isto sobre Z" — nenhuma chave em comum cruza os dois lados. **Limite honesto (revisão de 09/12/2026):** isso vale para as colunas e para o registro definitivo (`responses`). Enquanto as respostas estão no buffer, quem lê o banco com papel privilegiado consegue ligar cada linha do buffer ao avaliador sem nenhuma coluna em comum, porque o envio grava o buffer e marca a atribuição na mesma transação. O admin da empresa não tem esse acesso; o operador tem. Ver §3.11. (Nota histórica, corrigida na auditoria de 2026-06-11: o design original previa uma tabela `response_final_comments` pra comentário final; o modelo C1 — `PRODUCT.md` §3.5 — a descartou **antes de ela existir**. Comentário é por pergunta, em `responses.comment`.)

### 3.2 IDs não-sequenciais

Todos os IDs de `responses` são **UUID v4** (aleatórios), não inteiros sequenciais. Isso impede reconstruir a ordem de inserção e correlacionar com a ordem de conclusão dos assignments.

### 3.3 Buffer com embaralhamento no Postgres (`pending_submissions`)

Quando um avaliador submete suas respostas, elas **não vão direto pra `responses`**. O fluxo é:

1. As respostas (notas + comentário por pergunta, quando houver) vão pra `pending_submissions` no Postgres (Neon, mesmo banco das tabelas de avaliação). O schema dessa tabela **não carrega `evaluator_id` nem `assignment_id` nem timestamp preciso** (ver §3.1).
2. O `cycle_assignment` correspondente é marcado como concluído imediatamente — `is_completed = true`, único bit (sem progresso parcial). Atualiza o dashboard do avaliador.
3. **Quando o ciclo encerra**, o cron diário (§3.10 — checa transições 1×/dia, 03:00 UTC) pega as respostas de `pending_submissions` **daquele ciclo já fechado**, **embaralha** a ordem (Fisher-Yates), **aplica a regra de agrupamento** (§3.5) **sobre o conjunto final de respondentes** gravando `evaluator_role` pós-agrupamento, grava em batch em `responses` (com `inserted_at_day = NOW()::date`), e **remove as rows processadas** — tudo em **uma única transação ACID**. Enquanto o ciclo está **ativo**, as respostas ficam intactas no buffer (sem agrupamento, sem `responses`, **sem relatório**): o agrupamento roda **uma única vez, no fechamento** (decisão 2026-06-09), pra ser função limpa de quem efetivamente respondeu — nunca incremental.

Resultado: mesmo que alguém tente correlacionar timestamps em `responses`, **não há correlação a explorar** — várias submissões entram juntas, fora da ordem original, sem qualquer hora/minuto/segundo (`inserted_at_day` é `DATE`, não `timestamp`).

**Por que `pending_submissions` no Postgres e não em Redis** (mudança do design original):

- **Transação ACID atômica.** Submit grava N rows em `pending_submissions` + marca `cycle_assignments.is_completed = true` numa única transação no mesmo banco. Com Redis + Postgres, isso seria dois sistemas independentes — se um sucesso e outro falha, fica estado inconsistente (assignment marcado como concluído mas respostas perdidas, ou vice-versa). No mesmo banco, isso é impossível por construção.
- **Auditabilidade via SQL.** Toda query em `pending_submissions` é uma query SQL no Postgres, logada pelos mecanismos do banco. Logs externos (§3.11) capturam isso sem precisar interceptar dois sistemas distintos. Em Redis seria preciso instrumentar separado, com risco de gap entre os logs.
- **Menos infra, menos custo de operação.** Uma dependência a menos (Upstash) é uma conta a menos, uma chave de API a menos pra rotacionar, uma superfície a menos pra hardening. Em V1 com baixo volume, Postgres é mais que suficiente.
- **Segregação por privilégio de role, não por sistema.** O `pending_submissions` tem RLS (`sonar_app` só `INSERT/SELECT` mediante session vars; sem `UPDATE`/`DELETE` exceto pelo worker via role privilegiado). A "separação física" é dada pelo modelo de privilégios + logs externos auditáveis, não pela tecnologia subjacente.

**Tempo de vida do buffer:** `pending_submissions` vive **até o fechamento do ciclo** — o shuffle roda uma única vez, no fechamento (§3.10; decisão 2026-06-09), e então limpa as rows processadas. Honestidade sobre o trade-off: no design anterior (drenagem diária) o buffer durava ~24h; finalizar o agrupamento só no fechamento alongou essa janela pra duração da janela de resposta do ciclo. O que continua valendo: o buffer **não acumula histórico entre ciclos** (pós-shuffle, zero), e a janela maior é exatamente o motivo de os logs externos (§3.11, Mitigação 1) serem parte não-negociável do modelo.

### 3.4 Comentários textuais

O Sonar suporta comentário **por pergunta** (modelo C1 — `PRODUCT.md §3.5`), nas perguntas marcadas com `supports_comment`, e, desde a M0046 (14/12/2026), um comentário **por seção**, no fim de cada seção, sobre a seção como um todo. Cada um é opcional ou obrigatório conforme a configuração do ciclo. O comentário de seção é uma linha própria das mesmas tabelas (seção + texto, sem nota, §3.1) e passa pelo mesmo caminho: o mesmo envio atômico, o mesmo buffer, o mesmo embaralhamento e o mesmo papel pós-agrupamento das notas de quem escreveu. Quando as respostas de uma pessoa não entram no relatório (abaixo do piso), os comentários de seção dela também não entram. O tratamento de anonimato:

- Armazenados em `responses.comment`, **sem vínculo com `evaluator_id`**.
- Embaralhados pelo worker antes de gravar (junto com as notas).
- Quando exibidos no relatório, aparecem na ordem embaralhada da gravação e **sem atribuição** — só o texto cruza pro leitor.
- A regra de agrupamento de classes (§3.5) se aplica também aos comentários — comentários de categorias agrupadas pertencem ao bucket combinado.

**Limites desta proteção**: ver §5.

### 3.5 Mínimo de respondentes e regra de agrupamento de classes

**Mínimo absoluto pra liberar relatório**: 2 respondentes não-self totais (somando todas as categorias `subordinate`/`peer`/`leader`/`manager` + customizadas), **contados sem a resposta do responsável pelo feedback quando ele é um dos avaliadores** (§3.13): com ele entre os respondentes, são necessários 3. Abaixo disso, o relatório **não é gerado** — o avaliado vê uma mensagem clara explicando que o ciclo não teve respondentes suficientes pra preservar anonimato.

**Onde a decisão fica (M0045, 14/12/2026).** "Este avaliado tem relatório" é o veredito do agrupamento no fechamento, gravado pelo worker em `cycle_report_meta.quorum_met`. Todo leitor decide por essa coluna (o relatório, o dashboard, a home e a planilha do admin, o e-mail de resultados); nenhum compara uma contagem com 2 por conta própria. Até a M0045 cada um fazia essa comparação, e a home do admin a fazia sobre as avaliações concluídas, que incluem a autoavaliação.

**Esse piso é de anonimato, não de confiabilidade estatística (decisão 2026-06-09).** Liberar o relatório com 2 respondentes garante *anonimato*, não que a nota seja estatisticamente confiável — confiabilidade de score individual exige bem mais avaliadores (~8 pares pra *r* ≥ 0,70; Greguras & Robie 1998), e relatar com 2-3 é o que Bracken & Rose (2011) chamam de *microsample*, "potencialmente inadequado". Por isso um relatório com **<4 respondentes não-self** carrega uma **ressalva explícita de baixa confiabilidade** (renderiza e exporta normal, só avisa o leitor a tratar os números como indicativos). O limiar vive em `src/lib/reports/status.ts` (`isLowReliability`, `RELIABILITY_THRESHOLD = 4`). Os dois pisos são ortogonais: **2** libera (gate de anonimato), **4** desliga a ressalva (gate de qualidade, não bloqueia nada). As bases também são diferentes (correção de 09/12/2026): o piso de anonimato conta só respondentes **anônimos**; a ressalva conta todo avaliador cuja nota entra nas médias, o que inclui a avaliação identificada do responsável pelo feedback (§3.16). Com 3 anônimos e o responsável são 4 avaliadores, sem ressalva. Isso vale para os ciclos iniciados antes de 14/12/2026; nos novos, o responsável é um dos anônimos e as duas contagens coincidem. Ver `docs/LIMITS.md` §2.

**Pra mostrar uma categoria separada no relatório**: **≥3 respondentes nela**. Categorias com <3 são **agrupadas com vizinhas na hierarquia** de `evaluator_role_categories` (ver `PRODUCT.md` §1 "Hierarquia de papéis") até o bloco somar ≥3, preservando a resposta sem revelar a cardinalidade do outlier. O bloco em que está a resposta do responsável pelo feedback precisa de **3 respondentes além dele** (§3.13); os outros blocos não mudam.

A regra é aplicada **pelo worker no fechamento do ciclo** (§3.10), uma única vez sobre o conjunto final de respondentes, gravando `evaluator_role` pós-agrupamento direto em `responses.evaluator_role`. Não há campo "effective" congelado em `cycle_assignments` — single source of truth é o conteúdo de `responses`.

**Por que ≥3 (e não ≥2 como o design anterior)**: ≥2 era proteção fraca — em "5 pares + 5 líderes + 2 gestores", os 2 gestores apareciam separados, e basta o avaliado saber que existem só ~2 pessoas no papel de gestor pra inferir as identidades. ≥3 fecha esse vão. O custo é maior pressão pra empresa garantir massa em cada categoria; pra mitigar, agrupamos categorias vizinhas em vez de descartar respostas.

**A regra é um problema de partição (reescrita 2026-06-05).** Como uma resposta só pode ser agrupada com **vizinhos adjacentes na hierarquia**, todo bucket é necessariamente um **trecho contíguo** das categorias ordenadas por `hierarchy_level`. Logo a regra é: ordena as categorias não-self por nível e corta a linha em trechos contíguos onde **cada trecho soma ≥3**. Entre todas as partições possíveis, escolhe a **mais coerente** — o menor "trecho mais largo" (menor span de hierarquia dentro de um bucket) — e, como desempates, a mais resolvida (mais buckets), depois menor span total, depois cortes mais à esquerda. Uma categoria com ≥3 fica no seu próprio bucket; categorias fracas (1–2) se juntam aos vizinhos mais próximos necessários pra fechar ≥3, **sem arrastar pra dentro uma categoria forte autossuficiente**.

**Por que partição coerente (e não a cascata gulosa do design anterior)**: o design original (até 2026-06-05) absorvia cada categoria fraca no **vizinho mais populoso**. Isso colapsava demais: em "3 pares + 2 líderes + 1 gestor", os líderes(2) eram puxados pros pares(3) — categoria forte que já podia ser reportada sozinha — e o gestor seguia junto, produzindo um único balde "Pares + Líderes + Gestores (6)" que dilui feedback de pares com feedback de liderança. A partição coerente preserva "Pares (3)" puro e junta "Líderes + Gestores (3)". O critério "menor span máximo primeiro" também evita o oposto — espalhar um par junto dos chefes — preferindo sempre o agrupamento mais apertado na hierarquia (ex.: "abaixo × acima" em vez de um bloco que atravessa toda a hierarquia). Comparado modelo-a-modelo nas 512 configurações com 3–4 categorias e 1–4 respondentes cada: a nova regra **nunca** produz bucket abaixo de 3 (anonimato idêntico ao guloso), **nunca** regride resolução nem coerência, e melhora um ou ambos em ~31% dos casos.

**Trade-off honesto (cardinalidade)**: dividir mais expõe mais *metadado estrutural* — o avaliado vê tamanhos de bucket mais finos (ex.: "Pares (3)" revela que havia exatamente 3 pares, enquanto o balde único de 6 escondia o split). Isso **nunca** fura o piso ≥3: o vazamento é estrutural (quantos / que tamanho), nunca atributivo (quem disse) — qualquer resposta individual continua indistinguível entre ≥3. Trocamos um pouco de ocultação de cardinalidade por resolução semântica substancialmente melhor.

**Algoritmo (worker aplica por avaliado):**

```
Para cada avaliado, ao processar pending_submissions:
  counts = contagem por evaluator_role no buffer

  # Self é exceção estrutural, sempre separado, nunca agrupado.
  Se 'self' em counts:
    bucket['self'] = counts['self']            # = 1

  ativos = categorias não-self com >=1 respondente,
           ordenadas por hierarchy_level ascendente (linha de adjacência)
  total  = soma dos ativos

  # O responsável pelo feedback lê o relatório. Se ele respondeu numa
  # categoria anônima, a resposta dele não conta para os pisos do trecho
  # em que cai, e só desse trecho (§3.13).
  resp           = categoria em que o responsável respondeu (ou nenhuma)
  total_valido   = total - (1 se resp existe, senão 0)
  conta(trecho)  = soma do trecho - (1 se o trecho contém resp, senão 0)

  Se total_valido >= 3:
    # Buckets são trechos CONTÍGUOS da linha ordenada (só vizinhos
    # adjacentes podem se agrupar). Enumera os 2^(n-1) jeitos de cortar
    # entre categorias adjacentes; mantém as partições onde TODO trecho
    # tem conta(trecho) >= 3; escolhe:
    #   1) menor span máximo por trecho   (coerência — bucket mais apertado)
    #   2) mais trechos                    (resolução)
    #   3) menor span total
    #   4) cortes mais à esquerda          (determinístico)
    # (n = categorias distintas com respondente pra ESTE avaliado —
    #  pequeno; brute force é barato e auditável por leitura.)
    Para cada trecho da melhor partição:
      bucket[trecho] = soma do trecho
      receptor = membro com mais respondentes ORIGINAIS
                 (empate → menor hierarchy_level) — seu slug é gravado
                 em responses.evaluator_role pra todas as respostas do pool
  Senão se total_valido == 2:
    bucket['general'] = total       # acima do piso (>=2), abaixo de >=3;
                                    # com o responsável dentro, o Geral tem 3
  Senão (total_valido < 2):
    nada é emitido (relatório suprimido)

  # As contagens exibidas são as reais (o responsável incluído). O veredito
  # "há relatório" (total_valido >= 2) é gravado em
  # cycle_report_meta.quorum_met.

  # Nome do bucket combinado: todas as categorias do trecho, unidas por
  # " + ", ordenadas por hierarchy_level ascendente.
  # Exemplos:
  #   Pares(3) sozinho           → "Pares (3)"
  #   Líderes(2) + Gestor(1)     → "Líderes + Gestores (3)"
  # Bucket Geral: rótulo "Geral (X + Y + ...)", mesma ordenação.
```

**Cenários ilustrativos** (categorias e níveis: liderados=10, pares=20, líderes=30, gestores=40; espelham `src/lib/anonymity/grouping.test.ts`):

| Cenário | Composição | Resultado no relatório |
|---|---|---|
| **α** | 3 pares + 2 líderes + 1 gestor + self | Pares(3) fica puro; líderes(2)+gestor(1) fecham ≥3 juntos. → **Self / Pares (3) / Líderes + Gestores (3)** |
| **β** | 2 liderados + 2 pares + 2 líderes + 2 gestores | Ninguém ≥3 sozinho; split contíguo mais apertado (abaixo × acima). → **Liderados + Pares (4) / Líderes + Gestores (4)** |
| **γ** | 3 liderados + 3 pares + 3 líderes + 3 gestores | Todos ≥3 → quatro buckets separados. → **Liderados (3) / Pares (3) / Líderes (3) / Gestores (3)** |
| **δ** | 3 liderados + 2 pares + 1 líder + 2 gestores | Isolar Liderados(3) forçaria um Pares+Líderes+Gestores(5) largo (span 20); o split abaixo×acima (span 10 cada) é mais coerente. → **Liderados + Pares (5) / Líderes + Gestores (3)** |
| **ε** | 1 liderado + 1 par + 1 líder + 1 gestor + self | Dados ralos: nenhum trecho contíguo soma ≥3 exceto a linha inteira. → **Self / Liderados + Pares + Líderes + Gestores (4)** |
| **ζ** | 1 par + self apenas | Total não-self = 1, abaixo do mínimo. → **Relatório não gerado**, badge "Aguardando avaliações adicionais". |

**Com o responsável pelo feedback entre os avaliadores** (como líder do avaliado; espelham `src/lib/anonymity/owner-aware-grouping.test.ts`):

| Cenário | Composição | Resultado no relatório |
|---|---|---|
| **η** | o responsável + 1 par | Sem a resposta dele sobra 1 pessoa. → **Relatório não gerado**. |
| **θ** | o responsável + 2 pares | Sobram 2: piso do relatório, sem bucket nomeado. → **Geral (Pares + Líderes) (3)** |
| **ι** | o responsável + 3 pares | Sobram 3 no grupo dele. → **Pares + Líderes (4)** |
| **κ** | 3 liderados + 2 pares + o responsável | Sem ele, "Pares + Líderes" teria só os 2 pares. → **Liderados + Pares + Líderes (6)** (sem a regra seria Liderados (3) / Pares + Líderes (3)) |
| **λ** | 3 pares + 3 líderes, um deles o responsável | "Líderes" teria 2 além dele. → **Pares + Líderes (6)** |
| **μ** | 3 liderados + 3 pares + 4 líderes (um deles o responsável) + 3 gestores | 3 líderes além dele; os outros grupos seguem o piso de 3. → **Liderados (3) / Pares (3) / Líderes (4) / Gestores (3)** |

**Edge cases adicionais:**

- **Empate em `hierarchy_level`** (ex.: empresa cadastrou "Líder técnico" e "Líder de pessoas" ambos level=30): categorias de mesmo nível ficam adjacentes na linha ordenada (span 0 entre elas), então a partição contígua as trata naturalmente — juntas formam um trecho de span 0; separadas quando cada uma já tem ≥3.
- **Nome do bucket combinado: transparência de composição.** O bucket exibido lista **todas** as categorias que compõem o pool (receptora + agrupadas), unidas por " + " e ordenadas por `hierarchy_level` ascendente. Exemplo: 5 líderes + 1 gestor → "Líderes + Gestores (6)". A composição é **persistida no fechamento** em `cycle_report_meta.buckets` (M0031), pela mesma execução de `simulateGrouping` que carimba `responses.evaluator_role` — o relatório exibe ("Você foi avaliado por: …") sem recomputar a regra em read-time. Para o bucket Geral, mesma regra: "Geral (Pares + Líderes)". Racional: o agrupamento agrega respostas em um único score que **não** pode ser desempacotado em "o que cada categoria disse" — o respondente único continua impossível de identificar nas respostas pooled. O que o rótulo combinado revela é a *composição do pool* (metadado), não as *respostas* (dado). Esconder a composição enganaria o avaliado sobre a origem do feedback ("80% por Pares" sugere que só pares avaliaram quando na verdade um líder também avaliou) — honestidade sobre a fonte do feedback > esconder cardinalidade quando a resposta individual já está protegida pela agregação. A cardinalidade do outlier pode ser inferida em alguns casos (ex.: receptor strong tinha ≥3, bucket final tem 4 → 1 absorvido), mas isso não viabiliza desanônimização. **Emenda em 2026-05-28**: a versão anterior desta regra ocultava categorias absorvidas; foi revertida porque o ganho marginal em privacidade de cardinalidade não compensava o custo em transparência semântica pro avaliado.
- **`self` é exempt nas duas pontas.** Nunca é agrupado (1 respondente, estruturalmente único e sabido) e **nunca é destino** de agrupamento (uma categoria fraca não vira "Autoavaliação"). No algoritmo, `self` é removido dos ativos antes da partição.
- **`feedback_owner`, só nos ciclos iniciados antes de 14/12/2026 (M0043, §3.16).** Neles a avaliação do responsável pelo feedback é identificada: bucket próprio, rotulado com o nome dele, nunca agrupado, nunca destino. E **não conta para o piso de 2**: o piso conta só respondentes anônimos. Com "responsável + 1 anônimo", a resposta anônima ficaria sozinha ao lado de uma identificada, então ela é descartada e o relatório é suprimido, como sempre abaixo de 2 anônimos. As notas do responsável entram nas médias dos avaliadores e na nota final (decisão 2026-12-07); o comentário dele aparece rotulado, separado dos anônimos. As duas exceções estruturais vivem em `src/lib/anonymity/structural-roles.ts`. Nos ciclos novos o responsável é um avaliador anônimo como os demais, e o que muda por causa dele são os pisos (acima e §3.13).
- **"Geral" como bucket sintético.** Valor literal `'general'` em `responses.evaluator_role`, sem row correspondente em `evaluator_role_categories`. UI hardcoda o `display_name` "Geral" pra esse slug.

**Histórico do modelo de agrupamento:**
- Até 2026-06-05: **cascata gulosa** — cada categoria fraca absorvida no vizinho adjacente mais populoso.
- Desde 2026-06-05: **partição contígua coerência-primeiro** (esta seção). Motivo da troca: a cascata gulosa dissolvia categorias fortes autossuficientes (ver "Por que partição coerente"). A troca foi validada modelo-a-modelo (0 violações de anonimato, 0 regressões de resolução/coerência, ~31% de melhora nas 512 configurações) antes de tocar `src/lib/anonymity/grouping.ts`.
- Desde 2026-12-14: a mesma partição, com os pisos contados **sem a resposta do responsável pelo feedback** no trecho em que ela cai (§3.13). Os critérios de coerência e desempate não mudaram; sem responsável entre os avaliadores, o resultado é idêntico ao anterior.

Esta regra é **codificada e fixa** — não é configurável pelo administrador.

### 3.6 Transparência da regra de agrupamento durante a configuração

Pra não esconder a regra do admin que cria o ciclo, a UI mostra em tempo real, na Tela 5 (Respondentes) do wizard de criação — com o resumo repetido na Tela 6 (Revisão) —, uma **simulação do agrupamento** baseada nas atribuições configuradas:

- Cada categoria que **será agrupada** (por ter <3 respondentes) recebe borda amarela e mostra o bucket combinado em que cai: "1 gestor → entra no bucket **Líderes + Gestores**".
- Quando o total de respondentes não-self é exatamente 2 (não dá pra formar trecho ≥3), eles caem em **Geral**, com borda laranja e o aviso "se ficar <2, será omitido do relatório".
- Categorias que terão ≥3 respondentes sozinhas ficam neutras (sem destaque) — viram bucket próprio.
- O admin pode (a) ignorar e prosseguir, (b) adicionar mais respondentes pra cada categoria virar bucket próprio, (c) remover respondentes singulares e simplificar o ciclo.

Isso transforma uma regra escondida no backend em decisão consciente do admin. Coerente com a filosofia do projeto: anonimato auditável é também *transparente sobre como funciona*. A simulação reproduz o algoritmo exato que o worker rodará (§3.5) — mesmo código compartilhado entre wizard e worker.

### 3.7 Logging mínimo em rotas sensíveis

- Rotas de submissão de resposta **nunca** registram nos logs a identidade do respondente em conjunto com o conteúdo da resposta. O evento de submissão (`buffer_write`) carrega apenas o id do ciclo e a contagem de linhas — sem avaliador, sem avaliado, sem notas, sem comentários.
- O logger central (`src/lib/logger.ts`) só aceita **eventos tipados**: cada tipo de evento declara exatamente quais campos saem, e não existe caminho de payload livre — um valor acidental (e-mail cru, fragmento de senha, conteúdo de resposta) não tem por onde vazar pra uma linha de log.
- Logs externos (workspace isolado no Better Stack — §3.11) registram o catálogo tipado: eventos de autenticação, escritas/drenagens do buffer (contagens), execuções dos dois crons (o diário e o lembrete das 8h aos responsáveis pelo feedback, só com contagens), encerramentos de ciclo, exports de relatório, liberações antecipadas de relatório (§3.15) e as duas mudanças de conta que só o `super_admin` faz (§3.8.1). Nunca conteúdo de resposta.
- **Comentário recusado pelo filtro de qualidade não é registrado em lugar nenhum** (decisão 07/12/2026): a verificação (`src/lib/evaluations/comment-quality.ts`) roda no navegador e no servidor; o servidor só responde "há comentários a revisar", sem log, sem auditoria e sem gravar nada.
- **Erros não são registrados com a mensagem** nos caminhos que tocam respostas. O Drizzle monta a mensagem do erro com a query e os parâmetros dela, então uma falha ao gravar `responses` no shuffle de fechamento imprimiria comentários e notas. Nesses caminhos (cron e encerramento manual), o erro vira só nome + código (SQLSTATE do Postgres ou código de rede), pela função `summarizeError` em `src/lib/error-summary.ts`. As recusas e falhas dos crons entram no catálogo com a rota, o motivo ou a etapa: `cron.request_rejected` e `cron.step_failed`.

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

Quando uma dessas rotas precisa de fato ler dado em tabela RLS-protegida — o caso óbvio é o login, que precisa achar o usuário pelo email *antes* de saber a qual empresa ele pertence — o acesso passa por uma função `SECURITY DEFINER` específica e estreita. `dbPublic` por si só nunca lê dado tenant-scoped; toda exceção é nomeada, restrita em campos retornados, e auditável. As subseções seguintes documentam as cinco exceções desse tipo existentes em V1, todas no ciclo de autenticação/onboarding.

**Login: bypass controlado via `SECURITY DEFINER`**

O login é a única exceção arquitetural ao padrão "tudo passa por `withTenant`". Razão: pré-autenticação, a aplicação só tem o email fornecido pelo usuário — não sabe ainda a qual empresa ele pertence, portanto não pode setar `app.current_company_id` antes da query. Não setar nada deixa as policies em fail-closed e o login falha por "usuário não encontrado" mesmo pra credenciais válidas.

A saída é a função `find_user_for_login(p_email text)`, criada em migration 0007. Marcada como `SECURITY DEFINER`, roda com privilégios do dono da tabela `users` (`neondb_owner`, que tem `BYPASSRLS`) e portanto bypassa as policies. Característica importante: a função é uma **porta**, não uma janela. Ela:

- Aceita apenas o email como argumento, sem flexibilidade.
- Filtra rigorosamente por email (com parameter binding na invocação).
- Retorna **apenas** os campos necessários pra autenticação e decisão de redirecionamento: `id`, `password_hash`, `role`, `company_id`, `user_is_active`, `company_is_active` (esse último pra implementar PRODUCT.md §3.8 — admin bloqueado quando empresa suspensa, member sempre passa).
- Não expõe outros campos de `users` nem permite query arbitrária.
- Adiciona `SET search_path = public` como defesa contra schema-shadowing attacks (atacante criando uma tabela `users` em schema arbitrário pra interceptar o lookup).

A função sempre retorna **exatamente uma linha**, mesmo quando o email não existe — propriedade necessária pra estratégia de timing-side-channel descrita na próxima subseção.

Reforço: essa é a **primeira de cinco** portas de bypass de RLS existentes em V1, todas estritamente no núcleo de autenticação. A segunda (`find_session_user`) cobre a hidratação de sessão; a terceira (`consume_onboarding_token`, M0010, corrigida na M0012) consome o token e ativa a conta; a quarta (`create_onboarding_token`, M0012) emite o token; a quinta (`peek_onboarding_token`, M0036, aprovada em revisão arquitetural 2026-06-12) valida o link **sem consumir**, antes do formulário — todas descritas abaixo. Desde a M0044 as três portas de token também servem ao "Esqueci minha senha", com um parâmetro de propósito, sem porta nova (ver "Reset de senha" abaixo). Toda outra rota autenticada passa por `withTenant`. As cinco estão documentadas e justificadas aqui; uma **sexta** `SECURITY DEFINER` aparecer no código exige discussão arquitetural explícita **antes** do commit (CLAUDE.md §7) — não pode ser commit casual. Cada porta dessas ignora RLS; quanto menos portas, mais o sistema é auditável.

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

**Status atual em V1: standby.** O NextAuth v5 beta 31 rejeita a combinação `Credentials provider + session.strategy = "database"` com `UnsupportedStrategy` (descoberto no smoke test do passo 7 da Sprint 0, 13/05/2026). Em vez de implementar o workaround de "JWT-com-sessão-fake-em-DB" — que dobra o código de auth e adiciona uma camada de indireção que enfraquece a auditabilidade —, optamos pelo Plano B documentado no `TODO.md`: `session.strategy = "jwt"`. O token assinado carrega `userId`, `role`, `companyId`, `isActive`; `getCompanyContext()` lê desse shape sem precisar de query por request.

**Duração e reconferência da sessão (decisão 09/12/2026, `src/lib/auth/session-policy.ts`).** Um JWT não tem linha no banco para apagar, e o Auth.js reassina o cookie a cada página, então o `maxAge` sozinho é só um limite de inatividade. Até 09/12/2026 este documento dizia que a sessão durava no máximo 1 hora; não era verdade: quem continuasse navegando, mesmo desativado ou com a senha trocada, seguia dentro sem limite. Duas regras, aplicadas no callback `jwt`, passam a valer:
- **Teto de 12 horas contadas do login**, com ou sem atividade (um dia de trabalho; sessão mais curta derrubava quem tinha várias avaliações com comentário obrigatório para responder).
- **Reconferência a cada 5 minutos** contra o banco, pela porta `find_user_for_login` (M0007, sem porta nova): a conta ainda existe, está ativa, tem o mesmo papel e a mesma empresa, e a senha é a mesma do login (o token guarda uma impressão digital truncada do hash, nunca o hash). Se algo mudou, a sessão termina e fica a linha `auth.session_revoked` na trilha.

Consequências pra esta seção:
- `find_session_user` **continua criada e versionada** no banco (M0009 não é removida) e o adapter override em `src/auth.ts` **continua no código**. Os dois ficam dormentes — esperam o dia em que o flip de `"jwt"` → `"database"` no `session` config seja tudo que precisa pra ativá-los.
- A "segunda porta `SECURITY DEFINER`" descrita acima é **infraestrutura pronta**, não código morto. Auditor que veja ela hoje, sem chamada associada, deve ler esta nota e o `TODO.md` (entradas "Plano B para Credentials + database session" + "Migrar pra database session quando Auth.js v5 stable sair").
- Trade-off honesto: enquanto estivermos em JWT, **revogação não é instantânea**. Um usuário desativado, ou cuja senha foi trocada, continua com a sessão válida até a próxima reconferência: no máximo 5 minutos, mais a página que já estava aberta. Se o banco estiver fora do ar na hora da reconferência, a sessão é mantida e conferida de novo na requisição seguinte (derrubar todo mundo numa oscilação de conexão não protegeria nada: sem banco o app não entrega dado nenhum).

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

**Validação prévia do link: quinta porta `SECURITY DEFINER`**

`peek_onboarding_token(p_token_raw)`, criada na M0036 (revisão arquitetural 2026-06-12, regra CLAUDE.md §7). É a checagem **read-only** que a página `/onboarding` faz antes de renderizar o formulário de senha.

*Por que existe.* Achado de smoke test (2026-06-12): a página renderizava o formulário às cegas — um link consumido, expirado ou inexistente mostrava os campos de senha e só falhava depois que o usuário digitava e submetia. A correção exige perguntar "este link ainda é usável?" **antes** de renderizar. Pré-autenticação, essa pergunta é irrespondível sem porta: `onboarding_tokens` é RLS-forced sem policy de leitura pré-auth, e a empresa é desconhecida até o token resolver — o mesmo argumento estrutural das portas de consume/create.

*Por que não reutilizar o `consume`.* Validar **sem consumir** é obrigatório: scanners de e-mail (Outlook Safe Links e afins) fazem GET preventivo em links — consumir no render queimaria todo convite antes do clique do usuário. Daí uma porta separada e estritamente read-only: `STABLE`, `LANGUAGE sql`, um único `EXISTS` — sem escrita, sem control flow, auditável de relance.

*Boolean-only é o contrato anti-enumeração.* A função retorna um único boolean. Sem motivo, sem dado de usuário, sem metadado de token: quem sonda não distingue "nunca existiu" de "já usado" de "expirado" de "usuário desativado". É mais restrito que o `error_reason` do consume (que ao menos é visível pra aplicação como auditoria). O predicado de elegibilidade espelha exatamente o CASE de validação do consume — token existe, não consumido, não expirado (mesma fronteira `expires_at >= NOW()` do claim), usuário ativo e não-onboardado. Se os guards do consume mudarem, o peek muda na mesma migration.

*UX-only, fail-open.* O peek decide só qual painel renderizar (formulário vs "este link não é mais válido"). O `consume_onboarding_token` no submit permanece a autoridade única — `peek=true` nunca é decisão de segurança (o token pode expirar entre o render e o submit). Se a chamada falhar (hiccup de banco), a página **renderiza o formulário** — degrada pro comportamento pré-M0036 em vez de assustar um usuário com link saudável. A página nunca loga o token bruto (invariante do TODO.md).

**Reset de senha ("Esqueci minha senha"): as mesmas três portas, com propósito (M0044)**

Decisão da diretoria (07/12/2026, opção R1): o reset por e-mail reaproveita a infraestrutura do onboarding em vez de abrir uma sexta porta. `onboarding_tokens` ganhou a coluna `purpose` (`'onboarding'` | `'password_reset'`, CHECK + default `'onboarding'`), e `create_onboarding_token`, `consume_onboarding_token` e `peek_onboarding_token` passaram a receber o propósito.

*Por que não uma porta nova.* O reset precisa exatamente do que as três portas já fazem: emitir um token pré-autenticação guardando só o hash, validar o link sem consumir (scanners de e-mail) e trocar a senha de forma atômica e de uso único. Uma sexta função duplicaria esse código numa segunda cópia a manter em sincronia, e cada `SECURITY DEFINER` é uma porta a mais para auditar. Continuam **cinco**.

*Um token só vale para o próprio propósito.* As três funções filtram por `purpose`. Um link de onboarding apresentado em `/redefinir-senha` (ou o contrário) é tratado como token inexistente: `consume` responde `invalid_token` sem nenhum dado de usuário, e `peek` responde `false`. Um token novo invalida apenas os tokens vivos do **mesmo** propósito.

*Quem pode receber um link de reset.* Só usuário ativo, que já fez onboarding, de empresa ativa e que **não** é `super_admin`. A função recusa com `not_onboarded` (quem nunca criou senha recebe, em vez disso, um link novo de onboarding, de 72h) e com `not_allowed` (`super_admin`, cuja senha só se troca via SQL). A checagem existe na aplicação (`src/lib/auth/reset-recipient.ts`) e de novo no banco, nas três funções.

*O pedido não revela se a conta existe.* A tela responde sempre a mesma coisa. A busca do usuário (`find_user_for_login`, M0007), a emissão do token e o envio do e-mail rodam **depois** da resposta (`after()` do Next), então nem o conteúdo nem o tempo da resposta dependem da conta. Freios: 20 pedidos/min por IP (mensagem "muitas tentativas") e 3 pedidos a cada 15 min por e-mail, independente do IP. Neste último o pedido é descartado em silêncio e o último link enviado continua valendo. Na Upstash a chave do limite por e-mail é o SHA-256 do endereço, nunca o endereço.

*Token e link.* 32 bytes gerados no Node, só o SHA-256 no banco, validade de **1 hora**, uso único. Um pedido novo invalida o link anterior. Abrir o link só valida (`peek`); a senha só muda no envio do formulário (`consume`). Depois do reset, a conta recebe o e-mail "sua senha foi alterada", com data e hora de Brasília. Não há login automático.

*Trilha.* Eventos `auth.password_reset_requested` (e-mail mascarado + resultado: link enviado, link de primeiro acesso, não elegível, limitado, falha) e `auth.password_reset_completed` (id do usuário). Nunca o token, nunca a senha. Exceções são registradas só com nome e código (`summarizeError`), porque a mensagem de erro do driver traz os parâmetros da query, token e hash incluídos.

*Sessões abertas com a senha antiga.* Trocar a senha (por este fluxo ou em Configurações) encerra as sessões abertas com a senha anterior, em todos os aparelhos, na reconferência seguinte: em até 5 minutos (ver "Duração e reconferência da sessão" acima). Em Configurações, a própria sessão que trocou a senha é encerrada na hora e a pessoa entra de novo.

*O e-mail não é alterado pelo admin da empresa (decisão 09/12/2026).* O link de reset vai para o e-mail cadastrado. Enquanto o admin pôde editar o e-mail de um colaborador, bastava trocá-lo por um endereço dele, pedir o reset e entrar como a pessoa: ler o relatório dela mesmo tendo sido avaliador (§3.13) e responder avaliações em nome dela. Agora só o `super_admin` altera um e-mail, e cada alteração gera a linha `account.member_email_changed` na trilha (ids, nunca os endereços). E-mail errado se corrige desativando o cadastro e criando outro. Limite honesto: a trava está na aplicação (`updateMember`); a policy de admin em `users` ainda permitiria o UPDATE, então uma trava em trigger entra na próxima migration.

*Só o `super_admin` promove alguém a administrador (decisão 22/12/2026).* Um admin lê os relatórios da empresa, então quem pudesse promover estaria distribuindo essa leitura. A ação "Tornar administrador" recusa qualquer papel que não seja o `super_admin`, e cada promoção gera a linha `account.admin_granted` na trilha (quem promoveu, quem foi promovido e a empresa; só ids). Antes disso, um admin só nascia por operação direta no banco, que não deixa linha nenhuma na trilha (§3.11). A promoção não abre nada retroativamente: a regra de subtração (§3.13) é calculada na leitura, a partir das avaliações que a pessoa já concluiu, então os relatórios de quem ela avaliou continuam fechados para ela. Limite honesto: como no e-mail, a trava está na aplicação; a policy de admin em `users` ainda permitiria um admin alterar o papel de alguém da própria empresa por uma requisição que a aplicação não faz. O trigger que impede as duas coisas está na migration de travas (`TODO.md`).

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

1. Transação ACID começa e toma o lock de fechamento em modo compartilhado (§3.10).
2. N rows inseridas em `pending_submissions` (uma por pergunta; o comentário, quando existe, vai na própria row da pergunta — modelo C1).
3. `cycle_assignments.is_completed = true`.
4. Transação commit.

Falha em qualquer etapa = nada persistido. Não existe estado meio-submetido entre `pending_submissions` e `is_completed`.

**`pending_submissions` (schema completo):** `id` (UUID aleatório), `cycle_id` (FK), `evaluatee_id` (FK), `snapshot_question_id` (FK; preenchido numa resposta de pergunta), `snapshot_section_id` (FK; preenchido num comentário de seção, M0046), `evaluator_role_slug` (slug real — o worker reescreve pós-agrupamento ao mover pra `responses`), `hierarchy_level` (cópia do nível da categoria), `score` (int 1–5; vazio num comentário de seção), `comment` (text nullable, max 1000 chars) e `created_at` (`DATE`, só o dia). **Não tem** `evaluator_id`, `assignment_id`, horário, nem IP de origem. Nenhuma coluna diz quem respondeu.

**`cycle_assignments`:** `id`, `cycle_id`, `evaluator_id`, `evaluatee_id`, `evaluator_role_category_id`, `template_id`, `snapshot_template_id`, `is_completed`, `completed_at`, `created_at`, `updated_at`. **Não tem** `questions_answered`, `last_question_index`, nem qualquer campo de progresso parcial. **Tem** `completed_at` e `updated_at` com hora: o instante em que aquele avaliador enviou. (Até 09/12/2026 este documento dizia que a tabela não guardava o momento da submissão; guarda.)

**O que liga as duas tabelas enquanto o buffer existe.** Nenhuma coluna. Mas as N linhas do buffer e a marcação `is_completed` são gravadas na mesma transação (é o que garante que nenhuma resposta se perde), e o Postgres carimba toda linha com o identificador da transação que a gravou. Quem consegue ler as duas tabelas com papel privilegiado junta uma à outra por esse carimbo. Isso não aparece no schema e não é acessível ao admin da empresa nem ao respondente, mas existe: é o limite tratado em §3.11.

### 3.10 Shuffle de fechamento (cron diário)

**Quando roda (1×/dia, meia-noite Brasil → 03:00 UTC):** o cron faz duas coisas, nesta ordem, numa única transação — (1) `cycle_run_daily()` **fecha** ciclos cujo `response_window_end` passou (desde a M0029 ele não ativa mais drafts — ativação é só pelo wizard); (2) o worker `runClosingShuffle` drena `pending_submissions` **apenas dos ciclos já `closed`** pra `responses`. Um ciclo que fecha hoje é finalizado no mesmo run. Madrugada local = menos submissões em curso = menos race entre submit e shuffle.

**Por que só no fechamento (decisão 2026-06-09):** o agrupamento (§3.5) tem que ser função do conjunto **final** de respondentes. O design anterior drenava o buffer todo dia e gravava `evaluator_role` pós-agrupamento de forma **imutável** sobre contagens parciais; como `is_completed` só cresce, uma categoria que cruzava 2→3 no meio da janela deixava no `responses` final um bucket de **contagem 1** — furando o piso ≥3 (§3.5) na leitura. Finalizar **uma única vez, no fechamento**, elimina isso: nenhuma resposta é carimbada sobre contagem parcial e o resultado é estável. Custo deliberado: enquanto ativo, **não há relatório** (tela nem PDF) — uma vista parcial só mostraria agrupamento provisório, exatamente o que se elimina.

**Processo (uma única transação):**

1. `cycle_run_daily()`: **fecha** actives vencidos (M0029: não ativa drafts).
2. Lê as rows de `pending_submissions` cujos ciclos estão `closed` (join em `cycles.status`).
3. Embaralha em memória (Fisher-Yates, global).
4. **Para cada `evaluatee`**, conta respondentes por categoria via `cycle_assignments.is_completed` (contagens **finais** — o ciclo já fechou) e **aplica o algoritmo de agrupamento (§3.5)** — produz o `evaluator_role` final por response (original / receptor do trecho agrupado / `'general'`). Respostas de categorias abaixo do piso são omitidas (§3.5).
5. INSERT em batch em `responses` (`inserted_at_day = NOW()::date`, `evaluator_role` pós-agrupamento).
6. Grava (upsert) **`cycle_report_meta`** por avaliado: contagem de respondentes não-self, nota final ponderada (avaliadores e self, M0028) e a **composição dos buckets** exibida no relatório (`[{slug, label, count}]`, M0031) — os agregados que o avaliado não consegue derivar sob RLS (a policy de member em `cycle_assignments` é evaluator-scoped). Sem nenhum dado por avaliador — só contagens e scores.
7. Remove **exatamente as rows lidas** de `pending_submissions` (delete por id).
8. Commit.

**Ordem entre envio e fechamento (lock de fechamento, 09/12/2026 — `src/lib/anonymity/closing-lock.ts`).** Antes de ler o buffer (e, no cron, antes de fechar os ciclos), a transação toma um lock consultivo do Postgres em modo **exclusivo**. Cada envio de avaliação segura o mesmo lock em modo **compartilhado** do começo ao fim da sua transação. Consequências:
- o fechamento espera os envios em andamento terminarem, então toda resposta de quem viu o ciclo ativo está no buffer quando ele é lido;
- um envio que chega durante o fechamento espera a transação terminar (sem erro: a tela só demora um instante a mais) e então encontra o ciclo encerrado;
- duas drenagens nunca rodam ao mesmo tempo (dois encerramentos manuais, ou um manual e o cron).

Sem o lock havia duas corridas, raras mas graves, encontradas na revisão de 09/12/2026: (1) um envio confirmado logo depois da leitura do buffer ficava para a execução seguinte, que processava só aquelas linhas — podendo gravá-las num bucket de uma pessoa e sobrescrever a nota final do avaliado com a nota dela; (2) duas drenagens simultâneas gravavam as mesmas linhas duas vezes em `responses`, que é imutável. O lock é de transação: o próprio Postgres o libera no commit ou no rollback.

Resultado: `responses` recebe as respostas do ciclo embaralhadas e agregadas conforme a regra de privacidade, **de uma vez**. **Zero timestamps em hora/minuto/segundo**; ordem dentro do batch perdida.

**`responses` (schema final, permanente):** `id` (UUID v4), `cycle_id`, `evaluatee_id`, `question_snapshot_id` ou `snapshot_section_id` (um dos dois: resposta de pergunta ou comentário de seção, M0046), `evaluator_role` (slug pós-agrupamento: `'self'` / categoria do snapshot / `'general'`), `score`, `comment`, `inserted_at_day` (`DATE`). **Não tem `evaluator_id`, `assignment_id`, timestamp preciso, IP, user-agent.** UUID v4 evita reconstrução por ordem de inserção (§3.2).

**Trade-off explícito:** o worker é mais complexo (lê `evaluator_role_categories` por empresa, agrupa por evaluatee) e o **relatório só existe pós-fechamento** — em troca de agrupamento **consistente** (zero risco de bucket sub-≥3), schema limpo (sem `effective_role_for_report` congelado em `cycle_assignments`) e single source of truth `responses.evaluator_role`, gravado pelo worker.

### 3.11 Mitigação de buffer attack

**Ataque considerado.** Atacante com acesso ao Neon (operador Serraggio hipoteticamente malicioso, ou intruso com credencial roubada) pode ler `pending_submissions` **antes** do fechamento e ligar cada linha do buffer ao `evaluator_id` que a enviou.

**Sendo exatos sobre o quanto isso é fácil (revisão de 09/12/2026).** Versões anteriores deste documento falavam em "deduzir" o vínculo por replay de logs. Não é dedução: é uma consulta de leitura. O envio grava as respostas e marca `cycle_assignments.is_completed` na mesma transação, e o Postgres carimba as linhas das duas tabelas com o mesmo identificador de transação (a coluna de sistema `xmin`), visível a quem lê com papel privilegiado. Além disso, `cycle_assignments.completed_at` guarda o instante do envio. (Não executamos a consulta em produção; é o comportamento documentado do MVCC do Postgres.) Quem **não** consegue: o admin da empresa-cliente e os respondentes, que não têm policy de leitura no buffer. Quem consegue: quem tem a connection string da aplicação e se declara `super_admin`, ou quem usa `neondb_owner`.

**Janela.** Enquanto o ciclo está ativo, até o shuffle de fechamento (§3.10). E, depois dele, pelo tempo de **retenção de histórico do Neon** (restauração a um ponto no tempo): dentro dessa retenção, um operador pode abrir uma cópia do banco como ele era antes do fechamento, com o buffer ainda preenchido. Depois do shuffle e fora da retenção, o vínculo não existe mais em lugar nenhum: as linhas de `responses` são gravadas todas numa única transação, embaralhadas.

**Mitigações técnicas previstas (próxima migration, ainda não implementadas):** gravar `completed_at` e `updated_at` só com a data; regravar o buffer dos ciclos ativos no cron diário (linhas novas, em outra transação e outra ordem), para o carimbo durar no máximo um dia em vez da janela inteira; e reduzir a retenção de histórico do Neon ao mínimo operacional. Elas encurtam a janela, não a eliminam: contra o operador, a defesa continua sendo o conjunto abaixo.

**Mitigação 1 — Trilha de auditoria externa.** Implementada em 2026-06-11 (Better Stack, em workspace separado da conta principal da Serraggio). Duas trilhas, com escopos diferentes — e a honestidade sobre a diferença é parte da mitigação:

- **Trilha de aplicação (ativa hoje).** O logger central (`src/lib/logger.ts`) envia pro serviço externo todo evento relevante do lado da aplicação: autenticação (sucesso, falha, logout), **toda escrita da aplicação no buffer** (`buffer_write` — id do ciclo + contagem de linhas, nunca identidade nem conteúdo, §3.7), drenagens do buffer no fechamento (cron e encerramento manual, com contagens), encerramentos manuais (qual admin encerrou qual ciclo), exports de relatório (quem baixou qual PDF/planilha), liberações antecipadas de relatório (qual responsável liberou o de quem, §3.15) e as duas mudanças de conta que só o `super_admin` faz (troca do e-mail de login e promoção a administrador, só com ids). Os eventos são **tipados na origem** — não existe payload livre. O envio roda fora do caminho crítico e falha de envio nunca derruba a operação (a trilha é defesa em profundidade, não dependência de disponibilidade).
- **Trilha de banco (roadmap, ativável por upgrade).** Capturar o **texto de queries ad-hoc** executadas direto no banco (ex.: um operador no console do Neon) exige `pgaudit`, que no Neon é um arranjo de tier alto coordenado com o time deles; exportar os logs do Postgres (eventos de conexão) exige o plano Scale. **Hoje, uma query ad-hoc de operador não gera linha na trilha externa** — este é o limite honesto desta mitigação. Enquanto isso, o gap é coberto pelas Mitigações 2 e 4 (a query ad-hoc exige credencial privilegiada, cujo uso é contratualmente custoso e estruturalmente anômalo — a aplicação nunca usa esse role em runtime). Compromisso público: ativar o export de eventos de conexão (plano Scale) junto do lançamento comercial, e avaliar `pgaudit` quando o tier se justificar.

Propriedades da trilha externa:

- **Imutável pós-escrita, com escopo honesto.** O serviço é append-only: eventos gravados **não podem ser editados** por ninguém — nem pela Serraggio. O que o dono da conta consegue fazer é deletar a *fonte inteira*: um ato que não falsifica o histórico, deixa um buraco de continuidade detectável e é visível pra quem tem acesso de leitura. "Ninguém edita" é garantia técnica; "ninguém destrói" é garantia de detecção, não de impossibilidade.
- **Auditável pelo cliente.** O serviço permite membros read-only sem custo; colaboradores da empresa-cliente que pedirem recebem acesso de leitura (a Jobin pode auditar tudo).
- **Retention mínimo de 90 dias em produção.** (O ambiente de desenvolvimento usa retention curta até o lançamento.)

**Mitigação 2 — Cláusula penal contratual.** Serraggio Consultoria e Serviços Ltda assina contrato com cada empresa cliente com **cláusula penal anti-corrupção**. Caso seja provado (via logs externos) que houve tentativa de quebra de anonimato, a empresa-cliente pode acionar Serraggio pelo valor acordado em contrato. A cláusula cria **custo concreto** pra quebra. Combinada com logs externos imutáveis, o ataque vira detectável **e** caro — não é só "confia em mim".

**Mitigação 3 — buffer sem histórico.** `pending_submissions` vive até o fechamento do ciclo (o shuffle roda no fechamento — §3.10) e então é limpa por `DELETE`. A janela é a duração da janela de resposta do ciclo — **maior** que no design de drenagem diária (~24h), custo deliberado da decisão 2026-06-09 (agrupamento consistente sobre o conjunto final). Em troca, o atacante **não acumula histórico atacável** na tabela: pós-fechamento o buffer zera, e durante a janela toda leitura feita pela aplicação está coberta pelas Mitigações 1, 2 e 4. Limite honesto: "zera" vale para o banco como ele está agora. A retenção de histórico do Neon ainda permite reabrir o estado anterior ao fechamento por alguns dias (ver "Janela" acima); reduzir essa retenção é uma das mitigações previstas.

**Mitigação 4 — Privilégio mínimo do role da aplicação.** Duas camadas, com honestidade sobre o que cada uma segura (auditoria 2026-06-11, M0034):

- **GRANTs (camada dura).** `sonar_app` não tem `UPDATE` em `pending_submissions` nem `UPDATE`/`DELETE` em `responses` — revogados na M0034 porque nenhum caminho de código os usa. Isso vale pra **qualquer** sessão pela conexão da aplicação, inclusive uma que se declare `super_admin` via session var: reescrever uma resposta no buffer ou alterar/apagar uma response gravada falha no privilégio, antes de qualquer policy. `responses` ainda tem triggers de imutabilidade (reject UPDATE/DELETE) como cinto-e-suspensório; a remoção em massa só existe via `ON DELETE CASCADE` de um ciclo.
- **Policies por session var (camada de disciplina).** Member/admin só têm policy de INSERT no buffer (zero SELECT — nem o próprio respondente relê o que submeteu); a leitura e a drenagem são exclusivas do contexto `super_admin` que o código do fechamento estabelece, e ficam registradas na trilha externa (`buffer_drain`, Mitigação 1). **Limite honesto:** a separação por session var protege contra bugs de aplicação, não contra quem rouba a connection string — esse atacante seta a var sozinho e **lê** o buffer. Contra ele valem: os GRANTs acima (não consegue alterar nem apagar pra esconder rastro), a Mitigação 2 (custo contratual) e a trilha/roadmap da Mitigação 1. Acesso ad-hoc com `neondb_owner` segue anômalo por construção (a aplicação nunca o usa em runtime).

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

(O vínculo pergunta→seção não precisa de junction própria: `cycle_snapshot_questions` carrega `snapshot_section_id` diretamente, espelhando `questions.section_id` do pool.)

A interpretação da pergunta (`questions.description`, M0039) entra no snapshot junto com o texto: editar a interpretação no pool não muda o que um ciclo ativo ou encerrado mostra.

Quando um ciclo vira `active`, o sistema **copia** as rows relevantes do pool pras tabelas de snapshot, e popula `cycle_assignments.template_id` apontando pro snapshot do template do avaliado (não pro pool). `responses.question_snapshot_id` aponta pra `cycle_snapshot_questions.id` (não `questions.id`) — assim, mesmo se admin renomear a question no pool, a resposta histórica mantém o texto original.

**Escala de resposta — mesma disciplina, congelada na própria row do ciclo.** A escala Likert (os 5 rótulos) do ciclo é escolhida no draft (`cycles.scale_id`, FK pro pool editável `scales`, M0025) e **congelada na ativação** nas colunas `cycles.scale_name` + `cycles.scale_labels` por um trigger BEFORE UPDATE (`freeze_cycle_scale_on_activate`, M0026). Por ser um único valor por ciclo (não N rows como perguntas/seções), mora na própria row de `cycles` em vez de uma tabela `cycle_snapshot_*` dedicada — mas o motivo é o mesmo: editar ou arquivar uma escala no pool **não pode** mudar os rótulos de um relatório histórico. O CHECK `cycles_scale_frozen_when_active` torna o congelamento estrutural (todo ciclo não-`draft` carrega 5 rótulos válidos), e o trigger exige `scales.company_id = cycles.company_id` — guard cross-tenant: nem o cron super_admin congela escala de outra empresa.

**READ ONLY via trigger.** Tabelas `cycle_snapshot_*` têm trigger Postgres (`reject_snapshot_mutation`, M0015) que **bloqueia UPDATE e DELETE**. Apenas INSERT é permitido (no momento da criação do snapshot, em uma transação que vira `active`). Razão: imutabilidade explícita no banco — SQL ad-hoc não altera snapshot. Defesa em profundidade, não substituição da boa intenção.

**Exceção técnica única: bypass de super_admin no trigger.** A imutabilidade acima tem uma exceção deliberada: quando `app.current_user_role = 'super_admin'`, o trigger deixa passar. Razão estrutural: remover um ciclo de teste (`DELETE FROM cycles`) dispara `ON DELETE CASCADE` nas rows de snapshot — sem o bypass, a cascade morre no primeiro snapshot row e o super_admin não consegue limpar dados de teste. Por que admin/member **não** têm bypass: o ataque realista de manipulação de relatório vem de **admin** (insider da empresa-cliente), não do super_admin (entidade contratualmente responsável, §2) — admin precisa ser bloqueado loud; super_admin opera raramente, intencionalmente, com toda sessão SQL registrada nos logs externos (§3.11). Quem audita o histórico tem trilha completa de qualquer uso do bypass.

**Decisão arquitetural: tabelas separadas vs flag.** Considerada a alternativa de manter `sections`/`questions`/`templates` com uma flag `is_snapshot` e `cycle_id` opcional, mas rejeitada: (a) torna toda query do CRUD do pool ter que filtrar `is_snapshot = false`, fácil esquecer e vazar snapshot pra UI de edição; (b) torna toda query de pesquisa filtrar por `cycle_id` e `is_snapshot = true`, idem; (c) READ ONLY via trigger fica mais complicado (precisa diferenciar UPDATE em snapshot vs pool). Tabelas separadas mantêm os dois contextos (pool/CRUD vs pesquisa/snapshot) com queries naturalmente disjuntas e schema mais legível.

### 3.13 Quem avaliou e lê o relatório (ataque de subtração)

**O problema.** O admin participa de ciclos como avaliador (M0030) e lê os relatórios da empresa (M0033). Quem avaliou uma pessoa conhece as próprias respostas, então, ao ler o relatório dela, consegue **subtraí-las** dos agregados:
- com exatamente **2 avaliadores não-self** (bucket "Geral"), o que sobra **são** as respostas do outro avaliador, notas e comentários. O admin ainda sabe quem é essa pessoa, porque lê `cycle_assignments`;
- com **3 ou mais**, o que sobra é a média dos outros, o mesmo nível de agregação que o relatório já mostra.

A nota final tem a mesma propriedade, porque é linear nas notas: com 2 avaliadores, `2 × nota final − a própria nota` = a nota do outro (o teste `src/lib/reports/rater-access.test.ts` demonstra a conta).

**A regra (M0037, decisão 2026-12-07).** "Avaliou" = atribuição **concluída**, com o admin como avaliador e outra pessoa como avaliada. A autoavaliação nunca bloqueia (o admin lê o próprio relatório) e uma atribuição não respondida não colocou nada nos dados.
- **Relatório (PDF):** fechado para o admin que avaliou a pessoa, com qualquer número de avaliadores. A página do ciclo mostra "Você avaliou" no lugar do botão.
- **Planilha de notas:** continua com a nota final quando houve 3 ou mais avaliadores (a subtração só revela a média dos outros). Quando houve exatamente 2, a linha da pessoa sai com as notas em branco e a situação "Nota oculta: você avaliou esta pessoa".

**Onde é aplicada.** Duas camadas, com a mesma definição:
- **RLS:** a policy de admin em `responses` não devolve nenhuma linha sobre quem o admin avaliou no ciclo, e a policy de admin em `cycle_report_meta` esconde a linha no caso de exatamente 2 avaliadores. As duas falham fechado se `app.current_user_id` não estiver definido. Testes no `db:check` (M0037 R1–R5, M1–M4, F1–F2).
- **Aplicação:** `src/lib/reports/rater-access.ts` aplica a regra antes do banco, para o admin receber uma mensagem clara em vez de um relatório vazio.

**Limites honestos.**
- **A regra vale por pessoa.** Outro admin que não avaliou a pessoa baixa o relatório normalmente e pode repassá-lo a quem avaliou. O sistema não impede essa troca fora dele; isso fica com o contrato (§2) e com a trilha de exports (§3.11), que registra quem baixou cada PDF e planilha.
- **Com 3 ou mais avaliadores, quem avaliou ainda deduz a média dos outros pela nota final.** É o nível de agregação que o produto já aceita para todo leitor.

**O responsável pelo feedback: lê, com os pisos contados sem a resposta dele (decisão 14/12/2026, M0045).** A diretoria pediu que todos os avaliadores fossem anônimos, inclusive o responsável pelo feedback, que até então avaliava de forma identificada (§3.16). Ele continua lendo o relatório, porque conduz a devolutiva. É o mesmo ataque de subtração, agora num leitor que o processo exige. Fechar o relatório para ele, como para o admin, tiraria de quem dá a devolutiva o material da devolutiva; essa alternativa foi descartada.

A saída é tornar a subtração inofensiva: **a resposta do responsável não conta para os pisos do grupo em que cai**, e só desse grupo (§3.5).
- O relatório só existe com **2 respondentes anônimos além dele**.
- O grupo em que ele está só aparece separado com **3 respondentes além dele**.
- Os grupos em que ele não está continuam com o piso de 3.

Depois de descontar as próprias respostas, o que sobra para ele é o que qualquer outro leitor vê: um par, no piso do relatório, ou três ou mais num grupo nomeado.

*O que a regra evita, medido.* Em 200 composições (0–4 liderados, 0–4 pares, 1–2 líderes com o responsável entre eles, 0–3 gestores), sobre a função real de agrupamento:

| | Só a regra do §3.5 | Com os pisos sem a resposta dele |
|---|---|---|
| O responsável leria as respostas de exatamente uma pessoa | 4 | 0 |
| Sobrariam só 2 pessoas no grupo dele | 62 | 9, todas como "Geral" |

O custo: 4 composições deixam de ter relatório e 62 ficam com grupos mais largos. Os números são reproduzidos por `npm test` (`src/lib/anonymity/owner-aware-grouping.test.ts`).

*Onde é aplicada.* Na função única de agrupamento (`src/lib/anonymity/grouping.ts`), que o worker de fechamento e a prévia do wizard usam. O worker lê em `cycle_assignments` em qual categoria o responsável concluiu a avaliação (lado da identidade; o buffer não é tocado) e grava o veredito em `cycle_report_meta.quorum_met`. O wizard exige 3 avaliadores quando o responsável é um deles. A exceção ao bloqueio do admin acima está nas duas policies (M0045) e em `rater-access.ts`: o admin que é o responsável pelo feedback de uma pessoa lê o relatório dela mesmo tendo avaliado.

*Limites honestos da regra.*
- **O responsável sempre conhece o agregado exato dos outros do grupo dele**: a soma das notas de pelo menos 2 pessoas (3, quando o grupo aparece separado). Quando todos deram a mesma nota, o agregado é a nota de cada um. Isso vale para qualquer leitor de qualquer grupo; no grupo do responsável, ele chega lá descontando a própria resposta.
- **A regra desconta uma pessoa só**: o responsável escolhido na ativação, que não muda depois. Qualquer outro avaliador que leia o relatório por outro caminho continua sujeito ao bloqueio acima.
- **A visão do líder deixa de aparecer separada.** Com um único líder, a resposta dele entra num grupo com os vizinhos ("Pares + Líderes"). É o preço de torná-lo anônimo.
- **Comentários.** Os comentários do grupo do responsável, sem os dele, são de pelo menos 2 pessoas. O estilo de escrita continua sendo o limite do §5.1.

### 3.14 A autoavaliação é identificada

**O problema.** A tela de autoavaliação mostrava o mesmo aviso de anonimato das outras avaliações. Para ela, o aviso é falso: só o avaliado pode tê-la escrito. As notas da autoavaliação já apareciam no relatório (série própria, fora da média — §3.5) e na planilha do admin. O comentário era gravado em `responses`, mas o relatório o descartava.

**A regra (M0038, decisão 2026-12-07).**
- A tela de autoavaliação diz que ela é **identificada**: notas e comentários aparecem no relatório, lido pelo avaliado, pelo responsável pelo feedback e pela administração. O aviso de anonimato, o alerta de risco por estilo de escrita e o prompt de normalização deixam de aparecer nela.
- O comentário de self entra no relatório e no PDF, **rotulado como autoavaliação** e separado dos comentários anônimos.

**Ciclos antigos.** Quem respondeu antes da M0038 escreveu sob o aviso de anonimato. Cada ciclo registra qual aviso seus respondentes viram, em `cycles.self_assessment_disclosed`:
- `false` nos ciclos ativos e encerrados no momento da migration. O comentário de self aparece **só para o próprio avaliado**, e a tela mostra uma versão do aviso que diz isso;
- `true` nos rascunhos e em todo ciclo criado depois (padrão da coluna).

A flag não muda depois de criada: um trigger rejeita qualquer alteração, inclusive do `super_admin`. Virar um ciclo antigo para `true` exporia comentários escritos sob o aviso de anonimato, então mudar isso exige uma migration nova, revisada. Teste no `db:check` (M0038).

**Onde é aplicada.** Na aplicação, em `src/lib/reports/self-comment-access.ts`, chamada por `getEvaluateeReport`, o caminho único de todo leitor de relatório. Não em RLS: a policy filtra linhas, e aqui a nota da linha de self continua visível e só o comentário é retido. O aviso da tela de autoavaliação (`src/app/(app)/avaliar/[assignmentId]/RespondentNotice.tsx`) lê a mesma flag, para a promessa e o relatório não divergirem.

### 3.15 Liberação do relatório ao avaliado

**O que muda (M0041, decisão 2026-12-07).** Cada ciclo novo tem uma data de liberação (`cycles.report_release_at`), definida na Tela 1 do wizard como um número de dias depois do fim da janela de resposta: de 1 a 30, padrão 14 (decisão 09/12/2026). A data é sempre derivada da janela e não muda depois que o ciclo é iniciado; hoje isso é garantido pela aplicação (nada grava a coluna fora do rascunho), e uma trava em trigger entra na próxima migration. Entre o encerramento e essa data, a administração (e, a partir do PR 12, o responsável pelo feedback) lê os relatórios para preparar a devolutiva. O avaliado lê o próprio relatório a partir da data. No encerramento, ele recebe um e-mail com a data; na data, o e-mail de resultados.

**O admin também espera.** Um admin avaliado no ciclo não lê o próprio relatório antes da data: nem a página, nem o PDF, nem a linha dele na planilha de notas (que aparece com "Seu resultado: disponível em DD/MM").

**Onde é aplicada.** A liberação é checada na leitura, nunca pelo cron, então acontece no horário mesmo se o cron falhar:
- **RLS:** as policies de leitura do avaliado em `responses` e `cycle_report_meta` (member) só devolvem as linhas dele depois de `report_release_at`; as policies de admin escondem as linhas do próprio admin até a mesma data. São quatro policies. Testes no `db:check` (M0041 L1–L8).
- **Aplicação:** `src/lib/reports/release.ts` e `getReportStatus` mostram ao avaliado o estado "Disponível em DD/MM" em vez de um relatório vazio.

Ciclos criados antes da M0041 têm a data `NULL` e liberam no encerramento, como antes.

**O que isso não muda.** O anonimato de quem avaliou é o mesmo: a data só adia quando o avaliado lê, e quem lê durante o intervalo já lia o relatório no encerramento (§3.13 continua valendo para o admin que avaliou alguém).

**Liberação antecipada pelo responsável (M0047, decisão 22/12/2026).** O responsável pelo feedback (§3.16) pode liberar o relatório de um avaliado antes da data, depois da conversa de devolutiva, pelo botão "Liberar relatório" da página da devolutiva. A data continua valendo para quem ele não liberar. Cada liberação gera a linha `report.report_released_early` na trilha externa (ciclo, avaliado, quem liberou, se havia relatório e se o e-mail saiu) e o e-mail de resultados para o avaliado. No banco:
- **Uma linha por liberação**, na tabela `report_releases` (ciclo, avaliado, quem liberou, quando). `cycles.report_release_at` e `cycle_evaluatees` não mudam. As quatro policies acima passam a devolver as linhas do avaliado quando "a data chegou **ou** existe a linha de liberação dele".
- **Só o responsável daquele avaliado insere**, como ele mesmo, com o ciclo encerrado e a data ainda no futuro (policy `report_releases_feedback_owner_insert`, a única de INSERT da tabela). Nem o contexto `super_admin` da aplicação tem policy de INSERT: nada do que a aplicação roda nesse contexto (crons, encerramento) consegue liberar um relatório.
- **Só de inserção.** `sonar_app` não tem UPDATE nem DELETE na tabela, então a liberação não se desfaz nem muda de data.
- **Sem quórum também se libera.** Não há relatório, mas o avaliado passa a ver antes da data que não houve; por isso a policy não exige que exista relatório.
- **Aplicação.** A regra "a data chegou ou existe a linha" é uma função só (`isReportReleased` em `src/lib/reports/release.ts`), que recebe a data e a liberação no mesmo argumento: nenhum leitor consegue checar uma e esquecer a outra. A linha é lida por `src/lib/reports/early-release.ts`. Passam por ela o relatório e o PDF do avaliado, "Meus relatórios", a home e a página do ciclo do admin (para o relatório do próprio admin) e a planilha de notas. Os dois e-mails em lote (aviso de encerramento e resultado na data) deixam de fora quem já foi liberado.
- Testes no `db:check` (seção M0047): as recusas (outro member, outro admin, o próprio avaliado, o contexto `super_admin`, ciclo ativo, ciclo sem data, data já passada, segunda liberação, UPDATE e DELETE) e o que a linha abre (as linhas do próprio avaliado, como member e como admin, e nada para os outros).

**Placar na página do ciclo.** O admin vê, por responsável, quantas pessoas já foram liberadas ("3 de 6"), sem o nome dos avaliados. São contagens de duas tabelas que não falam de respostas (`cycle_evaluatees` e `report_releases`). O total de cada responsável inclui quem ficou sem relatório, de propósito: contar só quem tem relatório exigiria o veredito de quórum de cada pessoa, que a regra do §3.13 esconde do admin que foi um de exatamente 2 avaliadores dela, e o mesmo responsável mostraria totais diferentes conforme quem olha.

**O que a liberação antecipada não muda.** Ela muda **quando** o avaliado lê, não **o que** ele lê, e não cria leitor: quem lê antes dela já lia. A linha guarda o responsável, que todos no ciclo já conhecem, e o instante de um ato de gestão, sem relação com o momento de nenhuma resposta. Limites honestos: (1) a linha registra um clique, não prova que a conversa aconteceu; (2) como toda tabela, ela pode ser alterada por quem opera o banco com papel privilegiado, sem linha na trilha externa (§3.11).

### 3.16 Responsável pelo feedback

**O que é (M0042, decisão 2026-12-07).** Cada avaliado de um ciclo novo tem um responsável pelo feedback (`cycle_evaluatees.feedback_owner_id`), escolhido na Tela 5 do wizard (sugestão: o líder direto) e fixo depois da ativação. O responsável lê o relatório do avaliado a partir do encerramento, antes da data de liberação (§3.15), na área "Devolutivas", e conduz a conversa. Nunca é o próprio avaliado (CHECK `cycle_evaluatees_owner_not_evaluatee`).

**O responsável é um avaliador anônimo como os demais (decisão 14/12/2026, M0045).** Ele avalia a pessoa quando o admin o coloca entre os avaliadores, numa categoria comum (em geral "Líderes"; o líder direto vem sugerido). Na tela de resposta ele vê o mesmo aviso de anonimato de todo mundo, e no relatório a resposta dele entra nos grupos, sem nome. Como ele lê o relatório, os pisos são contados sem a resposta dele (§3.5, §3.13).
- **Aplicação:** a Tela 5 deixa o responsável entre os avaliadores, exige 3 avaliadores quando ele é um deles e mostra a prévia do agrupamento já com a regra (`src/app/admin/ciclos/feedback-owner.ts`). A ativação não cria mais nenhuma avaliação para ele.
- **Banco:** nada impede o responsável entre os avaliadores (M0045). A categoria `feedback_owner` continua reservada ao responsável da pessoa, e uma pessoa tem uma única atribuição por avaliado no ciclo, então ninguém responde das duas formas. Limite honesto: o banco ainda aceitaria uma atribuição nova em `feedback_owner`; a aplicação não cria mais nenhuma, e o gatilho que a recusa está na migration de travas (`TODO.md`).

**Ciclos iniciados antes de 14/12/2026: a avaliação identificada (M0043).** Neles a ativação criou para o responsável uma avaliação na categoria de sistema `feedback_owner`, respondida sob o aviso de que era identificada. Ela aparece no relatório com o nome dele, fora dos buckets anônimos e fora do piso de 2 (§3.5), e entra na nota final. Esses relatórios continuam assim: `responses` é imutável e as respostas foram dadas sob aquele aviso. Nesses ciclos o responsável nunca esteve entre os anônimos (as triggers da época recusavam), então não há o que subtrair.

**O responsável libera antes da data (M0047, decisão 22/12/2026).** Depois da conversa, ele pode liberar o relatório daquele avaliado sem esperar a data do ciclo; sem quórum, libera o aviso de que não houve relatório. É o único papel que libera: o admin acompanha pelo placar da página do ciclo, e o banco recusa qualquer outro (§3.15). Nos três dias anteriores à data, quem ainda tem alguém por liberar recebe um lembrete por e-mail com a contagem, sem nomes de avaliados.

**Quem lê o quê.** Policies em `responses` e `cycle_report_meta` deixam o member responsável ler as linhas dos avaliados pelos quais responde, e só essas; o admin responsável lê a empresa (M0033), inclusive o relatório de quem ele avaliou como responsável (M0045, §3.13). As páginas `/devolutivas/...` conferem que quem lê é o responsável daquele avaliado (`src/lib/reports/feedback-duty.ts`) e cada PDF baixado gera uma linha na trilha (§3.11) com o papel `feedback_owner`. É o mesmo relatório pós-agrupamento que o avaliado lê: nada por respondente.

**Limite honesto.** O responsável é mais um leitor do relatório, escolhido pela empresa. O sistema garante que a resposta dele não conta para os pisos do grupo em que cai; o uso que ele faz do relatório fica com o contrato (§2) e com a trilha de exports. Os limites da regra estão no §3.13.

---

## 4. O que cada parte precisa confiar

Anonimato auditável não significa "ninguém precisa confiar em ninguém". Significa que a confiança está distribuída e cada parte é verificável:

| Você precisa confiar que... | Como verificar |
|---|---|
| ...o código deployado em produção é o código do repositório público. | Endpoint público `GET /api/audit/schema-hash` expõe o hash da **estrutura** do banco em produção (tabelas, colunas, tipos, RLS, policies). Você aplica as migrations do repo num Postgres limpo, roda as mesmas queries e compara (§6.5). Limite honesto: prova a estrutura do banco, não o binário em execução — isso fica pro conjunto contrato + logs externos. |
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
Se a infraestrutura da Vercel, Neon ou Serraggio for completamente comprometida (atacante com acesso root a tudo), o atacante consegue ler logs em tempo real e reconstruir vínculos. Isso vale pra qualquer SaaS no mundo. E não é preciso tanto: acesso de leitura privilegiado ao banco durante um ciclo ativo (ou dentro da retenção de histórico depois dele) basta para ligar as respostas do buffer a quem as enviou, como detalhado em §3.11. O que o Sonar oferece contra isso é detecção e custo, não impossibilidade. **Mitigação**: práticas padrão de segurança (2FA, rotação de credenciais, logs externos imutáveis).

### 5.3 Análise estatística sofisticada com poucos respondentes
Se há apenas 2 ou 3 respondentes e suas respostas têm padrões muito distintos, alguém com acesso aos dados agregados pode tentar deduzir autoria. Por isso temos a regra de mínimo de respondentes pra liberar relatório, e o agrupamento de classes.

### 5.4 Coação fora do sistema
Se um chefe coage subordinados a mostrarem suas respostas antes de submeter, o Sonar não pode impedir. Isso é problema de cultura organizacional, não técnico.

---

## 6. Auditando o Sonar você mesmo

O código fonte completo do Sonar está em [GitHub - link a definir]. Você pode:

1. **Clonar o repositório** e ler o schema em `src/db/schema/` pra confirmar a separação descrita em §3.1 (`cycle_assignments`, `pending_submissions`, `responses`, `cycle_snapshot_*`).
2. **Ler o código de submissão** em `src/lib/evaluations/submit.ts` (chamado pela rota `src/app/api/avaliacoes/route.ts`) pra confirmar o logging mínimo descrito em §3.7 + o submit atômico descrito em §3.9.
3. **Ler o worker de shuffle** em `src/lib/anonymity/shuffle.ts` (regra de agrupamento em `src/lib/anonymity/grouping.ts`) pra confirmar o embaralhamento + a aplicação do agrupamento descritos em §3.5 + §3.10.
4. **Ler o trigger READ ONLY** das tabelas `cycle_snapshot_*` (migration de criação) pra confirmar a imutabilidade descrita em §3.12.
5. **Comparar o hash do schema em produção** (`GET /api/audit/schema-hash`) com o do repositório. Reprodução: aplique as migrations de `src/db/migrations` em ordem num Postgres limpo (mesma major do Neon), rode as três queries de catálogo que estão em `src/app/api/audit/schema-hash/route.ts` (colunas + posture de RLS + nomes/comandos de policies, tudo em ordem alfabética), monte o mesmo JSON e calcule `sha256(JSON.stringify(...))`. O endpoint devolve o hash, o algoritmo e as contagens; ele lê **apenas catálogo** (nunca dados de linha) e roda sob o role da aplicação, sujeito a RLS fail-closed.
6. **Pedir os logs externos** (workspace separado no Better Stack, ver §3.11) pra auditar a trilha de eventos da aplicação — escritas e drenagens do buffer (contagens), autenticação, encerramentos de ciclo e exports de relatório. O catálogo de eventos e o que cada um carrega estão em `src/lib/logger.ts`, auditável no código.

Se você encontrar uma falha que vaze anonimato, abra uma issue no GitHub — ou, se preferir contato privado, envie email para o canal listado no README.

---

## 7. Mudanças nesta política

Cada mudança neste documento é registrada em commit no repositório público. Não há versão "interna" deste documento — o que está aqui é o que está no produto.

**Última atualização** (2026-12-22, terceira revisão): §3.7, §3.11, §3.15 e §3.16. O botão de liberação antecipada, o placar por responsável na página do ciclo e o lembrete das 8h entram no texto, com os eventos novos da trilha (`report.report_released_early`, `cron.feedback_reminders_run`).

**2026-12-22, segunda revisão**: §3.15, M0047. O responsável pelo feedback pode liberar o relatório de um avaliado antes da data do ciclo. A liberação é uma linha em `report_releases`, tabela só de inserção em que apenas o responsável daquele avaliado insere; as quatro policies de leitura do avaliado passam a aceitar "a data chegou ou existe a linha". Muda quando o avaliado lê, não o que ele lê, e não cria leitor.

**2026-12-22**: §3.8.1 e §3.11. Só o `super_admin` promove um colaborador a administrador, e cada promoção gera a linha `account.admin_granted` na trilha externa.

**2026-12-14, quarta revisão**: §3.4. A tela de resposta passa a ter um comentário no fim de cada seção, opcional ou obrigatório por ciclo, gravado e lido sob as mesmas regras dos comentários por pergunta.

**2026-12-14, terceira revisão**: §3.1, §3.9 e §3.10, M0046. `pending_submissions` e `responses` passam a aceitar uma segunda forma de linha, o comentário de seção (seção + texto, sem nota), nas mesmas tabelas e sob as mesmas regras das respostas de pergunta.

**2026-12-14, segunda revisão**: §3.5, §3.13 e §3.16. Todos os avaliadores passam a ser anônimos, inclusive o responsável pelo feedback, que continua lendo o relatório; os pisos do agrupamento são contados sem a resposta dele no grupo em que ela cai (relatório com 2 respondentes além dele; o grupo dele separado só com 3 além dele). Ciclos iniciados antes disso mantêm a avaliação identificada do responsável.

**2026-12-14**: §3.5 e §3.16, M0045. O veredito "há relatório" passa a ser gravado no fechamento (`cycle_report_meta.quorum_met`) e lido por todos; a contagem de notas por pergunta, que ia ao navegador sem ser exibida, saiu dos dados do relatório; as triggers que mantinham o responsável pelo feedback fora dos avaliadores anônimos foram afrouxadas no banco, e a aplicação continua recusando até o wizard mudar.

**2026-12-08, sétima revisão**: §3.5 e §3.16 — o responsável pelo feedback avalia a pessoa de forma identificada (categoria `feedback_owner`, M0043): bucket próprio com o nome, fora do piso de 2 anônimos, dentro da nota final; nunca entre os avaliadores anônimos da mesma pessoa.

**2026-12-08, sexta revisão**: nova §3.16. Cada avaliado tem um responsável pelo feedback, que lê o relatório desde o encerramento e não pode ser um dos avaliadores daquela pessoa (banco e aplicação).

**2026-12-08, quinta revisão**: nova §3.15. O avaliado passa a ler o relatório na data de liberação do ciclo (padrão: 14 dias depois do fim da janela), checada na leitura por RLS; o admin avaliado espera a mesma data para o próprio relatório.

**2026-12-08, quarta revisão**: nova §3.14. A autoavaliação passa a ser declarada identificada, e o comentário dela entra no relatório. Nos ciclos criados antes da M0038, o comentário continua só com o avaliado.

**2026-12-08, terceira revisão**: §6 aponta o novo caminho do envio da avaliação. A gravação é a mesma (mesma transação, mesmo evento `buffer_write`); mudou só a porta de entrada, de server action para a rota `POST /api/avaliacoes`, para o formulário nunca perder respostas.

**2026-12-08, segunda revisão**: §3.7 registra que erros nos caminhos que tocam respostas saem só com nome + código, nunca com a mensagem, e inclui no catálogo as recusas e falhas do cron.

**2026-12-08**: nova §3.13. O admin que avaliou uma pessoa num ciclo não baixa o relatório dela e, quando foi um de exatamente 2 avaliadores, não vê a nota final dela na planilha. A regra fecha o ataque de subtração aberto desde a M0030 + M0033 e é aplicada em RLS (M0037) e na aplicação.

**2026-12-07**: correções de texto sem mudança de comportamento — §3.3 não cita mais comentário final; §3.6 aponta a simulação de agrupamento para a Tela 5 (e o resumo na Tela 6), onde ela de fato está; §3.10 registra que `cycle_run_daily()` só fecha ciclos desde a M0029; §6 aponta a server action de submissão real.

**2026-06-11** (segunda revisão — auditoria completa do sistema): §3.1/§3.4/§3.9/§3.12/§6 corrigidos pra remover referências à tabela `response_final_comments` (descartada pelo modelo C1 **antes de existir** — o texto antigo a descrevia como viva) e à quinta tabela de snapshot `_section_questions` (não existe; `cycle_snapshot_questions` carrega o vínculo de seção diretamente). Mitigação 4 do §3.11 reescrita em duas camadas honestas: GRANTs revogados na M0034 (`UPDATE` no buffer; `UPDATE`/`DELETE` em `responses` — valem contra qualquer sessão da aplicação, inclusive session var `super_admin`) vs. policies por session var (protegem contra bugs, não contra roubo da connection string — limite agora explícito).

**2026-06-11 (primeira revisão)**: Mitigação 1 do §3.11 reescrita pro que **existe de fato** — a trilha de auditoria externa foi implementada (Better Stack, workspace separado; logger central tipado em `src/lib/logger.ts` cobrindo auth, escritas/drenagens do buffer em contagens, cron, encerramentos e exports) e o documento agora declara explicitamente o limite: queries ad-hoc de operador direto no banco **não** geram linha externa hoje (captura statement-level exige `pgaudit`/tier alto no Neon — compromisso de roadmap registrado), e "imutável" significa não-editável (deleção da fonte inteira é possível pelo dono da conta, porém detectável). §3.7 atualizado com o catálogo tipado; Mitigação 4 alinhada.

**2026-06-10**: composição dos buckets persistida no fechamento em `cycle_report_meta.buckets` (M0031) e exibida no relatório ("Você foi avaliado por…") — transparência de composição do §3.5 materializada na UI. Tempo de vida do buffer corrigido em §3.3/§3.11: vive até o **fechamento do ciclo** (não ~24h — consequência da decisão 2026-06-09 de agrupar uma única vez). Exceção de super_admin no trigger de imutabilidade documentada em §3.12 (existia no código desde a M0015; agora está explícita aqui). Decisão de produto: admin nunca vê quem respondeu/quem falta — só contagens agregadas; sem botão de lembrete manual (`PRODUCT.md` §2.3).

**2026-06-05**: regra de agrupamento de classes (§3.5) trocada de cascata gulosa por **partição contígua coerência-primeiro** — preserva categorias fortes autossuficientes em vez de dissolvê-las; validada modelo-a-modelo (0 violações de anonimato, 0 regressões, ~31% de melhora nas 512 configurações). Categoria de sistema **Liderados** (`subordinate`) adicionada ao seed 360 (M0024); os quatro níveis não-self re-escalados pra 10/20/30/40 (liderados / pares / líderes / gestores). A regra vive só em `src/lib/anonymity/grouping.ts` — single source of truth do worker e do preview do wizard.

**2026-05-21**: buffer migrado de Redis pra Neon `pending_submissions` (mesma DB, transação ACID atômica, RLS + logs externos pra auditoria). Modelo de avaliação 360 documentado em detalhe (templates por cargo do avaliado; snapshot imutável em tabelas separadas `cycle_snapshot_*` com trigger READ ONLY; hierarquia de categorias `evaluator_role_categories` com cascata híbrida ≥3). Submissão single-session no client com zero escrita pré-submit. Cron shuffle diário aplica cascata em tempo de gravação (`responses.evaluator_role` pós-agrupamento, sem `effective_role_for_report` congelado em assignments). Mitigação de buffer attack via logs externos + cláusula penal contratual + TTL natural curto.

**Anterior**: revisão de schema crítico (multi-tenancy, Redis buffer, regra de agrupamento detalhada, dois tipos de comentário, suspensão granular).
