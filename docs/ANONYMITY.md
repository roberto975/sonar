# ANONYMITY.md

> Este documento descreve, em linguagem clara, como o Sonar trata anonimato: o que garantimos, como garantimos, e — **importante** — o que não conseguimos garantir.
>
> Se você é um funcionário convidado a participar de uma avaliação no Sonar, leia esta página antes de responder. Se você é um administrador implantando o Sonar na sua empresa, leia esta página antes de comunicar a política aos seus funcionários.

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

O banco de dados tem duas tabelas principais relacionadas ao ciclo de avaliação:

- **`assignments`**: registra quem deve avaliar quem (`evaluator_id`, `evaluatee_id`, `template_id`) e o status de conclusão (`is_completed`). Esta tabela tem identidade, mas não tem respostas.
- **`responses`**: registra as respostas (notas e comentários), com o papel do avaliador (par/líder/gestor/autoavaliação), mas **nunca** com `evaluator_id`. Esta tabela tem respostas, mas não tem identidade.

As duas tabelas **não compartilham nenhuma chave** que permita reconstruir o vínculo resposta → respondente.

### 3.2 IDs não-sequenciais

Todos os IDs de `responses` são **UUID v4** (aleatórios), não inteiros sequenciais. Isso impede reconstruir a ordem de inserção e correlacionar com a ordem de conclusão dos assignments.

### 3.3 Buffer com embaralhamento

Quando um avaliador submete suas respostas, elas **não vão direto pra `responses`**. O fluxo é:

1. As respostas vão pra um **buffer temporário** (`pending_submissions`).
2. O `assignment` correspondente é marcado como concluído imediatamente (pra atualizar o dashboard do avaliador).
3. **Uma vez por dia**, um worker pega todas as submissões pendentes do buffer, **embaralha aleatoriamente** a ordem, e grava em batch em `responses`. O buffer é zerado em seguida.

Resultado: mesmo que alguém tente correlacionar timestamps, **não há correlação a explorar** — várias submissões entram juntas, fora da ordem original, com `created_at` truncado por dia.

### 3.4 Comentários textuais

Quando o respondente deixa um comentário escrito, este recebe o mesmo tratamento das notas:

- Armazenado em `responses.comment`, sem vínculo com `evaluator_id`.
- Embaralhado pelo worker antes de gravar.
- Quando exibido no relatório, é embaralhado novamente, eliminando ordem de submissão como vetor de identificação.

**Limites desta proteção**: ver §5.

### 3.5 Mínimo de respondentes pra liberar relatório

- **Mínimo absoluto**: 2 respondentes totais. Abaixo disso, o relatório **não é gerado** — o avaliado vê uma mensagem clara explicando.
- **Por classe** (par/líder/gestor): quando há <2 respondentes em uma classe específica, ela é **agrupada** com outras classes sob o rótulo "Feedback geral", sem distinção de papel. Quando há ≥2 em cada classe, são exibidas separadamente.

Esta regra é **codificada e fixa** — não é configurável pelo administrador.

### 3.6 Logging mínimo em rotas sensíveis

- Rotas de submissão de resposta **nunca** registram nos logs a identidade do respondente em conjunto com o conteúdo da resposta.
- Logger central filtra automaticamente esses dados.
- Logs externos (enviados pra serviço de terceiros, em conta isolada) registram apenas eventos administrativos e tentativas de acesso.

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

1. **Clonar o repositório** e ler o `schema.ts` em `src/db/` pra confirmar a separação descrita em §3.1.
2. **Ler os endpoints de submissão** em `src/app/api/responses/` pra confirmar o logging mínimo descrito em §3.6.
3. **Ler o worker de shuffle** em `src/lib/anonymity/shuffle-worker.ts` pra confirmar o embaralhamento descrito em §3.3.
4. **Comparar o hash do schema em produção** (`GET /audit/schema-hash`) com o do repositório.
5. **Pedir os logs externos** (acessíveis em conta separada) pra auditar ações administrativas.

Se você encontrar uma falha que vaze anonimato, abra uma issue no GitHub — ou, se preferir contato privado, envie email para o canal listado no README.

---

## 7. Mudanças nesta política

Cada mudança neste documento é registrada em commit no repositório público. Não há versão "interna" deste documento — o que está aqui é o que está no produto.

**Última atualização**: 12/05/2026.
