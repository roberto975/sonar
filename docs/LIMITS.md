# LIMITS.md

> O Sonar tem um compromisso real com anonimato e com a honestidade sobre os próprios limites (CLAUDE.md §2.2). Este documento registra, em linguagem clara para **usuários** e para **auditores**, os limites que a arquitetura não resolve sozinha — sobretudo o risco de usar uma avaliação 360 para decisões administrativas. É a fonte de verdade da página `/docs/uso-administrativo` (mantê-los em sincronia).

---

## 1. Uso administrativo enviesa a avaliação

O Sonar é desenhado para promover o **desenvolvimento pessoal**: ajudar cada avaliado a enxergar como é percebido e onde pode crescer. Quando os mesmos resultados passam a alimentar decisões **administrativas** — promoção, remuneração, bônus, desligamento — a qualidade dos dados cai de forma documentada.

### O mecanismo

Quando um avaliador sabe que a nota dele afeta o emprego ou a carreira do avaliado, a motivação muda: deixa de ser *"dar a avaliação mais precisa"* e passa a ser *"dar a nota que produz o resultado que eu quero"* (Longenecker, Sims & Gioia, 1987, *"Behind the Mask: The Politics of Employee Appraisal"*). Isso aparece em duas direções:

- **Inflação (mais comum)** — o avaliador puxa as notas para cima para proteger um colega, evitar conflito ou não carregar a culpa de prejudicar alguém. As notas comprimem no topo e o relatório perde a variação que tornaria o feedback acionável.
- **Deflação (menos comum, mais tóxica)** — alguém rebaixa as notas para prejudicar um rival ou empurrar uma demissão.

Há ainda um **efeito de segunda ordem**: quando a equipe percebe que as consequências são reais, as pessoas param de dar feedback honesto. Isso ataca diretamente o que o Sonar oferece — feedback sincero viabilizado pelo anonimato.

### O que a evidência mostra

| Métrica | Desenvolvimento | Administrativo |
|---|---|---|
| Confiabilidade entre avaliadores (interrater) | ~0,69 | ~0,45 |
| Ganho de desempenho após o processo (effect size *d*) | ~0,25 | ~0,08 |

Fontes principais: Smither, London & Reilly (2005, meta-análise de 24 estudos longitudinais); Greguras et al. (2003); revisão APA / Nowack & Mashihi. Notas coletadas com consequências atreladas também sofrem mais viés de avaliador (leniência, *halo*, retaliação) — Antonioni & Park (2001).

### O que o Sonar pode e não pode fazer

**Pode** (e faz):
- Desencorajar o uso administrativo com **transparência** — aviso na criação do ciclo + a página `/docs/uso-administrativo`.
- Preservar o **anonimato por arquitetura**, reduzindo o viés de retaliação (ver [ANONYMITY.md](./ANONYMITY.md)).
- Registrar, aqui e no contrato Serraggio × cliente, que o uso administrativo é desaconselhado.

**Não pode**:
- **Impedir tecnicamente** que a empresa use os resultados para decisão administrativa. O relatório é entregue ao avaliado e à organização; o que se faz com ele depois está fora do alcance do sistema. Não há "bloqueio" de código para isso — prometê-lo seria desonesto.

A defesa, portanto, é **honestidade + contrato + combinação prévia com a equipe**, não um cadeado técnico. Coerente com o princípio do produto: anonimato e qualidade **auditáveis**, não prometidos.

### Recomendação

Use o Sonar para desenvolvimento. Se a organização precisa que o 360 informe alguma decisão, trate-o como **um insumo entre vários** — nunca a nota que decide sozinha — e seja transparente com a equipe sobre o uso *antes* de abrir o ciclo.

---

## 2. Quórum mínimo libera o relatório, mas não garante confiabilidade estatística

O Sonar libera o relatório com no mínimo **2 respondentes anônimos** (ver [ANONYMITY.md](./ANONYMITY.md) §3.5). A autoavaliação não conta para esse piso. A resposta do responsável pelo feedback também não: ele lê o relatório, então, quando é um dos avaliadores, são necessários 2 respondentes além dele (ANONYMITY.md §3.13). Esse piso é uma garantia de **anonimato** — abaixo dele o relatório não é gerado — e **não** uma garantia de **confiabilidade estatística** da nota individual.

A literatura é clara: confiabilidade individual de score exige bem mais avaliadores (~4 supervisores, **~8 pares**, ~9 subordinados para *r* ≥ 0,70 — Greguras & Robie, 1998), e relatar com 2-3 respondentes é o que Bracken & Rose (2011) chamam de *microsample* — "potencialmente inadequado para medição confiável".

Por isso, um relatório com **menos de 4 avaliadores além da autoavaliação** carrega uma **ressalva explícita de baixa confiabilidade**: ele renderiza e exporta normalmente, mas a interface avisa o leitor para tratar os números como **indicativos, não precisos**. Aqui conta todo avaliador cuja nota entra nas médias, o responsável pelo feedback incluído, quando ele respondeu (com ele e mais 3 pessoas são 4, sem ressalva). O limiar (4) está implementado em `src/lib/reports/status.ts` (`isLowReliability`), a contagem em `src/lib/reports/aggregate.ts` (`raterCount`), e os dois estão documentados em ANONYMITY.md §3.5.

> Resumindo os dois pisos, que servem a propósitos diferentes e contam coisas diferentes:
> - **2 anônimos, sem contar o responsável pelo feedback** → libera o relatório (gate de anonimato; ele lê o relatório e poderia descontar a própria resposta).
> - **4 avaliadores** (o responsável incluído) → abaixo disso, ressalva de baixa confiabilidade (gate de qualidade, não bloqueia nada).

---

## Última atualização

14/12/2026: o responsável pelo feedback passa a ser um avaliador anônimo; o piso de anonimato é contado sem a resposta dele. 09/06/2026: versão original.
