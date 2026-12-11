# Lista de limpeza — Fase 1 (Thor BJJ Flow)

> **Nada aqui foi apagado, mesclado ou alterado.** Este arquivo só lista os
> casos conhecidos da auditoria de 11/12/2026 para o Lucas decidir o que
> fazer com cada um. Nenhum dado real foi tocado na Fase 1.
>
> Como decidir: para cada caso, responda **manter os dois / mesclar (qual
> fica) / excluir (qual sai)**. A mesclagem, quando aprovada, precisa unir
> contratos, financeiro e frequência do registro descartado para o que fica
> — isso será feito numa etapa separada, com prévia, depois da sua decisão.

## 1. Alunos possivelmente duplicados

| Caso | O que foi observado | Decisão que o Lucas precisa tomar |
|---|---|---|
| Bento Mataine / Bento Mataini | Nomes quase idênticos na mesma página da lista | São a mesma pessoa? Se sim, qual grafia fica e qual registro é descartado? |
| Breno Nascimento / Bruno Nascimento | Mesmo nascimento e mesmo telefone | São a mesma pessoa com nome digitado errado, ou irmãos/gêmeos que compartilham o telefone do responsável? |
| Carlos Miguel Faria / Carlos Miguel Faria Ribeiro | Nome completo vs. nome com sobrenome extra | É o mesmo aluno? Se sim, qual nome completo fica? |
| Cauã Sousa / Cauã Souza | Variação Sousa/Souza | É o mesmo aluno? Se sim, qual grafia fica? |

**Regra para a mesclagem (quando aprovada):** manter o registro mais
completo (com CPF, telefone e contrato ativo), transferir contratos,
transações e check-ins do outro para ele e só então excluir o duplicado.
Nunca excluir antes de transferir.

## 2. Planos duplicados ou com erro

| Caso | O que foi observado | Decisão que o Lucas precisa tomar |
|---|---|---|
| Mensal R$ 250,00 × Plano Mensal R$ 180,00 | Dois planos "mensais" com valores diferentes | Qual é o plano mensal oficial (nome e valor)? O outro pode ser excluído ou precisa ser mantido por ter contratos antigos vinculados? |
| Família R$ 180,00 × Plano Família R$ 360,00 | Dois planos família com valores diferentes | Qual é o plano família oficial (nome e valor)? |
| Plano Amigo × Amigo (ambos R$ 120,00) | Mesmo plano, dois nomes | Qual nome fica? |
| "Plano casal embarcado (erro)" | O "(erro)" aparece na tela para o usuário | Qual é o nome correto desse plano? (Renomear; não excluir sem checar se há contratos vinculados.) |
| Todos os planos mostram "1 m" | Até o Bimestral aparece com duração de 1 mês | Confirmar a duração correta de cada plano (ex.: Bimestral = 2 meses) para corrigir no cadastro. |

**Atenção:** planos com contratos vinculados não podem ser excluídos sem
antes migrar esses contratos para o plano oficial. A lista oficial de
planos (nome, valor e duração) precisa ser definida pelo Lucas antes de
qualquer exclusão.

## 3. Cobranças possivelmente duplicadas (Financeiro)

| Caso | O que foi observado | Decisão que o Lucas precisa tomar |
|---|---|---|
| Gustavo Dos Santos Santos — 2× no mesmo dia e mesmo valor | Duas parcelas idênticas | É cobrança duplicada (excluir uma) ou são duas mensalidades legítimas (ex.: dois alunos/dependentes)? |
| Enzo Soares — 2× | Duas parcelas no mesmo período | Mesmo caso: duplicata ou cobrança legítima? |

**Como conferir antes de excluir:** abrir a ficha do aluno no Financeiro
e comparar descrição, contrato vinculado (`id_contrato`) e vencimento das
duas parcelas. Só excluir com certeza de duplicata — parcela excluída não
volta.

## 4. Usuário de teste

| Caso | O que foi observado | Decisão que o Lucas precisa tomar |
|---|---|---|
| "Admin Test" (Owner) | Usuário de teste com perfil Owner ativo | Pode ser excluído agora? Confirmar que ninguém usa essa conta no dia a dia antes de remover. |

## 5. Dados de teste na catraca

| Caso | O que foi observado | Decisão que o Lucas precisa tomar |
|---|---|---|
| "Teste da Silva" (6× em 02/12/2026) e outros 8 registros de teste no feed da catraca | Check-ins de teste misturados com os reais | Podem ser excluídos da tabela `checkins`? Confirmar que não há teste em andamento antes de limpar. |

## 6. Padronização de telefone

Telefones estão sem formatação única no cadastro (alguns com DDD, outros
sem, alguns com máscara). A Fase 1 só padronizou a **exibição** na lista de
alunos (formato `(22) 99999-9999`). A correção dos dados em si (incluir
DDD onde falta, remover caracteres) depende de conferir aluno por aluno e
não foi feita.

## Resumo das decisões pendentes do Lucas

1. Para cada aluno duplicado: mesma pessoa? Qual registro fica?
2. Lista oficial de planos (nome, valor, duração) — qual plano fica em cada par duplicado e qual o nome certo do "casal embarcado (erro)"?
3. Cobranças do Gustavo e do Enzo: duplicata ou legítima?
4. "Admin Test" pode ser excluído?
5. Registros de teste da catraca podem ser excluídos?
