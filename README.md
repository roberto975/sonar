# Sonar

**Avaliação 360° com anonimato auditável.**

O Sonar é uma plataforma SaaS de avaliação 360 graus construída em torno de um compromisso único: o anonimato dos respondentes não é uma promessa de marketing — é arquitetura, contrato e código aberto que qualquer pessoa pode auditar.

- **Produção**: https://app.usesonar.com.br
- **Operadora**: Serraggio Consultoria e Serviços Ltda — entidade jurídica independente da empresa que contrata o serviço.

---

## O problema

Empresas que querem rodar avaliações 360 esbarram em duas opções ruins:

1. **Construir internamente** — os colaboradores, com razão, não confiam no anonimato: a empresa é parte interessada *e* controla a infraestrutura.
2. **Contratar um SaaS fechado** — caro, rígido, e no fim a confiança continua sendo "acredite na nossa palavra". Nenhum fornecedor fechado deixa você conferir se o banco de dados realmente não guarda quem disse o quê.

Feedback sincero só existe quando quem responde acredita que não será identificado. E acreditar, aqui, não deveria ser um ato de fé.

## O modelo de confiança

**Anonimato técnico absoluto não existe** — qualquer plataforma depende de operadores humanos com algum nível de acesso. O que o Sonar oferece é **anonimato auditável**, sustentado por três pernas:

1. **Arquitetura** — o banco de dados é incapaz, por construção, de responder "quem deu esta nota": respostas nunca persistem vínculo com o avaliador (detalhes abaixo).
2. **Contrato** — a Serraggio opera o serviço como terceira parte, sob contrato com **cláusula penal anticorrupção**: a empresa-cliente não pode pedir quebra de anonimato, e a tentativa tem custo financeiro definido em contrato.
3. **Auditabilidade** — este repositório é o código que roda em produção. Qualquer colaborador cético, cliente ou jornalista pode ler o schema, conferir os endpoints e verificar que o sistema é honesto — inclusive sobre os próprios limites.

Essa combinação é mais forte do que qualquer fornecedor dizendo "100% anônimo". Nós nunca dizemos isso — os limites estão documentados em [`docs/ANONYMITY.md`](docs/ANONYMITY.md) §5 e [`docs/LIMITS.md`](docs/LIMITS.md).

## Como o anonimato funciona (resumo técnico)

A documentação completa, em linguagem clara, está em [`docs/ANONYMITY.md`](docs/ANONYMITY.md). O essencial:

- **Separação estrutural**: a tabela `responses` (notas e comentários) **não tem** `evaluator_id`, `assignment_id`, timestamp preciso nem IP — nenhuma chave a liga a quem respondeu. A tabela `cycle_assignments` (quem avalia quem) tem identidade, mas **não tem respostas** — só um bit de "concluiu".
- **Buffer + embaralhamento**: respostas submetidas ficam em `pending_submissions` (também sem identidade) e, **no fechamento do ciclo**, um worker embaralha tudo (Fisher-Yates), aplica a regra de agrupamento e grava em lote em `responses` com data (sem hora) — eliminando correlação por ordem ou timestamp.
- **Agrupamento de classes (piso ≥3)**: nenhuma categoria de avaliador aparece sozinha no relatório com menos de 3 respondentes; categorias pequenas são agrupadas com vizinhas na hierarquia por uma regra de partição fixa, não configurável, aplicada uma única vez sobre o conjunto final de respondentes.
- **Defesa em camadas no banco**: Row-Level Security forçada em todas as tabelas de tenant, role de aplicação sem privilégios de bypass, e exatamente **quatro** funções `SECURITY DEFINER` — todas no núcleo de autenticação, todas justificadas individualmente no `ANONYMITY.md` §3.8.1.
- **Trilha de auditoria externa**: eventos da aplicação (autenticação, escritas no buffer em contagens, encerramentos, exports de relatório) são enviados a um serviço externo append-only, em workspace separado da operadora — com escopo e limites declarados no §3.11.
- **Submissão single-session**: zero escrita no banco antes do envio final — não existe rascunho ou progresso parcial correlacionável a uma identidade.

## Audite você mesmo

O roteiro completo está em [`docs/ANONYMITY.md`](docs/ANONYMITY.md) §6. Em resumo:

1. **Leia o schema** em [`src/db/schema/`](src/db/schema/) — confirme que `responses` e `pending_submissions` não carregam identidade de respondente.
2. **Leia o pipeline de submissão** em [`src/lib/evaluations/submit.ts`](src/lib/evaluations/submit.ts) (chamado pela rota [`src/app/api/avaliacoes/route.ts`](src/app/api/avaliacoes/route.ts)) e o worker em [`src/lib/anonymity/shuffle.ts`](src/lib/anonymity/shuffle.ts) — regra de agrupamento em [`grouping.ts`](src/lib/anonymity/grouping.ts), com testes.
3. **Compare produção com o repositório**: `GET https://app.usesonar.com.br/api/audit/schema-hash` devolve o hash da estrutura do banco em produção — aplique as migrations de [`src/db/migrations/`](src/db/migrations/) num Postgres limpo, rode as mesmas queries de catálogo e compare.
4. **Confira o catálogo de eventos** da trilha externa em [`src/lib/logger.ts`](src/lib/logger.ts) — cada evento declara exatamente o que sai.
5. Encontrou algo que vaze anonimato? Abra uma issue, ou escreva para o contato abaixo.

Documentos que valem a leitura: [`docs/ANONYMITY.md`](docs/ANONYMITY.md) (modelo de ameaça e mitigações) · [`docs/LIMITS.md`](docs/LIMITS.md) (o que a arquitetura **não** resolve) · [`docs/COMMENTS_RISK.md`](docs/COMMENTS_RISK.md) (risco de identificação por estilo de escrita) · [`docs/PRODUCT.md`](docs/PRODUCT.md) (especificação funcional).

## Stack

Next.js (App Router) · TypeScript estrito · PostgreSQL (Neon) com RLS forçada · Drizzle ORM · Auth.js · Tailwind CSS · Resend · Vercel. Dependências travadas em versão exata, com cooldown de 30 dias para updates (`renovate.json`).

## Rodando localmente

```bash
git clone https://github.com/roberto975/sonar.git
cd sonar
npm ci

# Configure o ambiente — cada variável está documentada no template:
cp .env.example .env.local

# Aplique as migrations (requer um Postgres; veja DATABASE_URL_UNPOOLED no template):
npm run db:migrate

# Verifique o setup (conexões, RLS forçada, funções de auth, policies):
npm run db:check

npm run dev
```

Requisitos: Node.js ≥ 22 e um banco Postgres (o projeto usa [Neon](https://neon.com); qualquer Postgres ≥ 15 funciona para desenvolvimento — atenção ao setup de roles do `.env.example`, que é parte do modelo de segurança).

CI roda lint, typecheck, testes (vitest), build e auditoria de dependências em todo push e PR.

## Licença

[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only) — © 2026 Serraggio Consultoria e Serviços Ltda.

A escolha é deliberada e faz parte do modelo de confiança: a AGPL garante que **qualquer fork que rode como serviço de rede é obrigado a publicar suas modificações**. Ninguém pode pegar o Sonar, alterar o tratamento de anonimato e oferecer o resultado como caixa-preta — todo descendente deste código permanece auditável, como este.

## Contato

- Issues e discussões: neste repositório.
- Contato privado (relatos de segurança ou anonimato): robertoserraglio@gmail.com
