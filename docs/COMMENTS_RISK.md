# COMMENTS_RISK.md

> Este documento explica por que tornar comentários obrigatórios em um ciclo de avaliação **aumenta significativamente o risco de identificação dos respondentes**, e o que isso significa na prática.
>
> Se você é um administrador prestes a ativar essa opção, leia esta página antes de decidir.

---

## Por que comentários obrigatórios são problemáticos

A arquitetura do Sonar garante anonimato no plano técnico (ver [ANONYMITY.md](./ANONYMITY.md)): nenhum vínculo é armazenado entre uma resposta e quem a enviou. Mas comentários textuais introduzem um vetor que **a arquitetura não consegue proteger**: o estilo de escrita.

Quando alguém é **obrigado** a escrever um comentário, mesmo que não tenha o que dizer, tende a produzir frases curtas, específicas, e identificáveis. Isso é o oposto do que a gente quer.

### O problema das frases curtas obrigatórias

Compare:
- *Resposta voluntária*: "Acho que poderia melhorar a comunicação em reuniões."
- *Resposta obrigatória pra cumprir tabela*: "ok", "tá bom", "trabalhou bem", "sem comentários"

Frases curtas e específicas são **muito mais identificáveis** por quatro razões:

1. **Bordões pessoais aparecem mais** — a pessoa não tem tempo de pensar, então escreve do jeito que fala.
2. **Estilo de escrita fica mais evidente** — gírias, regionalismos, marcas pessoais.
3. **Volume reduzido facilita correlação** — em ciclos pequenos, basta o avaliado reconhecer 2 ou 3 estilos pra triangular o resto.
4. **Conteúdo factual idiossincrático** — quando alguém é obrigado a escrever algo e não tem feedback substantivo, recorre a fatos específicos ("você me ajudou naquele bug em fevereiro"), que são auto-identificadores.

### O que o Sonar pode e não pode fazer

**Pode** (e faz):
- Não armazenar vínculo entre comentário e autor.
- Embaralhar a ordem dos comentários antes de exibir, eliminando ordem de submissão como pista.
- Agrupar comentários de classes com <2 respondentes pra não revelar papel do autor.
- Oferecer orientação e ferramenta de normalização ao respondente antes do envio.

**Não pode**:
- Reescrever o texto do respondente automaticamente (isso introduziria custo, dependência de IA na rota crítica e risco de distorcer o feedback genuíno).
- Detectar se um texto é auto-identificador (problema duro de NLP, sem garantia).
- Forçar o respondente a se proteger.

## A decisão é sua, mas seja honesto com sua equipe

Se você ativa comentários obrigatórios, está fazendo um trade-off **legítimo** entre:

- **Ganho**: mais material qualitativo no relatório, sem "comentários vazios" porque era opcional.
- **Custo**: maior risco de identificação de respondentes por estilo, especialmente em ciclos com poucos respondentes por classe.

Recomendamos:

1. **Comunique a obrigatoriedade aos respondentes com antecedência**, explicando que o estilo de escrita é mais visível em respostas curtas e obrigatórias.
2. **Direcione os respondentes às boas práticas** (que aparecem na própria tela de resposta no Sonar).
3. **Considere alternativa intermediária**: tornar opcional, mas comunicar à equipe que comentários ajudam muito o avaliado. Maioria responde quando o pedido é claro.

## Quando comentários obrigatórios fazem sentido

Há casos onde o trade-off vale a pena:

- **Cultura organizacional madura** onde feedback escrito é prática estabelecida e as pessoas já escrevem com cuidado.
- **Ciclos grandes** (10+ respondentes por avaliado), onde o volume dilui o estilo individual.
- **Feedback de desenvolvimento** (não avaliação de performance), onde a identificação é menos sensível.

Em ciclos pequenos (3-5 respondentes por avaliado), pra avaliações com peso na carreira, **recomendamos manter comentários opcionais**.

---

## Última atualização

12/05/2026.
