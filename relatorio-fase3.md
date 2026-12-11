# Thor BJJ Flow — Relatório da Fase 3 (revisada)

Data: 11/12/2026. Cumulativo: v12 do monitor + Fase 1 + Fase 2 + cobrança recorrente v2 + Fase 3.
A régua de cobrança foi movida para a Fase 4 e **não** entra neste pacote.

## 1. Alerta de aluno sumindo (Dashboard)

- Novo `src/lib/retencao.ts`: compara a média semanal de treinos do aluno nas 6 semanas
  anteriores às últimas 2 semanas (janela de 8 semanas) com o comportamento recente.
  - **"Sumiu"**: padrão de ao menos 1 treino/semana, zero check-ins nos últimos 14 dias
    e 10 ou mais dias sem treinar.
  - **"Em risco"**: 7 a 9 dias sem treinar com padrão de ao menos 1x/semana, ou queda
    de 50% ou mais na média das últimas 2 semanas vs. padrão.
  - Só entram alunos com contrato ativo. Aluno sem nenhum check-in nas últimas 8
    semanas não entra no alerta (não há padrão para comparar — ver Frequência).
- Dashboard ganhou a seção **Retenção** com o cartão "Alunos sumindo": nome, faixa
  com graus, dias sem treino, padrão x recente, último treino, último contato
  registrado, botão de WhatsApp e botão **Registrar contato**.
- O contato é registrado na nova tabela `contatos_retencao` (canal + observação),
  pelo novo `src/components/registrar-contato-dialog.tsx`.

## 2. Melhoria da tela de Contratos

- Filtro por **plano** (novo) e atalho **"Vencendo em 30 dias"**: banner no topo com
  a quantidade de contratos com prazo terminando em até 30 dias; clicar filtra só eles.
- Ações rápidas por linha (ícones): **Histórico** (novo
  `src/components/contrato-historico-dialog.tsx` — todos os contratos do aluno:
  ativos, renovados e cancelados), **Ver parcelas** (novo
  `src/components/contrato-parcelas-dialog.tsx` — vencimento, competência, valor,
  status e pagamento, com totais) e **Trocar plano** (reutiliza o diálogo existente).
  Renovar e Cancelar continuam como estavam.

## 3. Ponta da faixa com graus, igual à real

- Novo `src/components/faixa-belt.tsx`, feito a partir da imagem de referência
  (`media-generation-faixa-ponta-graus-mockup-*.webp`): faixa na cor oficial do aluno
  (paleta de `src/lib/faixas.ts`), com a ponta na extremidade e as listras brancas
  dos graus. Faixas coloridas levam ponta **preta**; a faixa Preta leva ponta
  **vermelha** (#DC2626). O número de listras é o campo `graus` do cadastro
  (já existia no banco e no formulário — nenhuma migration foi necessária).
- Usado na coluna Faixa da lista de Alunos (versão compacta, ao lado do nome) e na
  ficha do aluno (versão maior). O `FaixaBadge` antigo continua existindo para
  outros usos, mas não é mais usado nesses dois lugares.

## 4. Aula experimental com página pública

- Página pública **/experimental** (`src/routes/experimental.tsx`, fora da área
  autenticada): nome, WhatsApp, e-mail, nascimento, turma de interesse, dia e turno
  preferidos, mensagem. Tela de sucesso após o envio.
- **Segurança do insert público**: a tabela `aulas_experimentais` NÃO tem policy
  para anon. O pedido passa pela função `solicitar_aula_experimental` (SECURITY
  DEFINER), que valida nome, telefone, dia e turma e barra repetição do mesmo
  telefone nas últimas 24h (anti-spam simples). `GRANT EXECUTE` para anon e
  authenticated.
- Não há grade oficial de turmas/horários cadastrada no sistema (decisão pendente
  do plano), por isso o formulário pede **turma de interesse e turno preferido**
  (Manhã/Tarde/Noite) e avisa que o horário exato é confirmado pela academia.
- Painel interno **/app/experimentais** (`src/routes/app.experimentais.tsx`, menu
  "Experimentais", owner/admin): cartões de pendentes/aprovadas/convertidas no mês,
  filtros por status e busca, ações Aprovar, Reagendar (novo dia + turno),
  Lembrar (abre o WhatsApp com a mensagem pronta), Converter e Cancelar.
- **Conversão**: abre o cadastro de aluno já preenchido com os dados do pedido
  (`prefill` novo no `AlunoFormDialog`; a recepção só escolhe o plano). Ao salvar,
  o pedido vira "convertida" e é vinculado ao aluno criado (`onSaved` agora
  devolve o id do aluno). Se o id não voltar, o painel tenta vincular pelo telefone.
- **Lembrete automático não existe ainda**: depende da automação de WhatsApp
  (régua, Fase 4). Por enquanto é o botão de WhatsApp com mensagem pronta.
- Dashboard mostra o cartão "Aulas experimentais" com os pedidos pendentes.
- Rotas registradas manualmente em `src/routeTree.gen.ts` (o Vite regenera o
  arquivo no `dev`/`build`); divulgar o link `/experimental` no Instagram e no
  tráfego pago.

## 5. Relatórios de inadimplência e frequência

Tela de Relatórios reestruturada, com seletor de **mês** (padrão: mês atual) e
comparação com o mês anterior onde faz sentido:
- KPIs: Recebido no mês (com mês anterior), Receita prevista, Inadimplência vencida,
  Retenção no mês.
- **Frequência por aluno no período**: treinos, dias distintos, média semanal e
  último acesso, com exportação XLSX.
- **Inadimplência por faixa de atraso**: 1–15, 16–30, 31–60 e 60+ dias, com
  quantidade de parcelas, alunos e valor, com exportação.
- **Financeiro por mês (últimos 6 meses)**: previsto x recebido, com exportação.
- **Financeiro por plano no mês**: recebido e previsto por plano, com exportação.
- **Evasão e retenção**: alunos novos, contratos cancelados, ativos no fim do mês
  e taxa de retenção, com exportação.
- Mantidos: distribuição por faixa e exportação NFS-e.
- A taxa de retenção é uma aproximação documentada na tela: ativos no início do
  mês = ativos hoje + cancelados no mês (contratos que começaram e terminaram
  dentro do mês não entram na conta).

## 6. Melhorias na tela de Configurações

- **Gestão de planos de verdade**: criar/editar agora inclui tipo (Mensal,
  Semestral, Anual, Amigo, Família), cobrança (Recorrente/À vista) e máx. de
  dependentes (Família). **Desativar em vez de excluir**: o botão de lixeira virou
  "Desativar" — o plano some das opções de novos contratos, mas o histórico é
  preservado; dá para reativar. Há filtro "Mostrar planos desativados".
- **Aviso de plano possivelmente duplicado**: ao criar, o sistema avisa se já
  existe plano com o mesmo nome ou com a mesma duração e valor, e pede confirmação.
- **Dados da academia** (nova tabela `configuracoes_academia`, linha única):
  nome, chave Pix e WhatsApp — começam vazios, o Lucas preenche. A chave Pix é
  o dado que faltava para as mensagens de cobrança (Fase 4).
- **Status das integrações**: Catraca com botão "Testar conexão" (mesma fonte da
  tela da Catraca: servidor local na porta 3001 — só responde na rede local);
  WhatsApp/Evolution API aparece como não configurado neste sistema, com a
  explicação de que a automação vive no stack de automação (Evolution + n8n).
- Planos desativados não aparecem mais em cadastro de aluno, troca de plano e
  renovação de contrato (filtro `ativo = true` nesses diálogos).
- Nova coluna `planos.ativo` (migration, default true).

## Migration

`supabase/migrations/20261211160000_fase3_retencao_experimental.sql` — somente
aditiva: `planos.ativo`, tabelas `configuracoes_academia`, `aulas_experimentais`
e `contatos_retencao`, função `solicitar_aula_experimental` + grants. Nenhum dado
existente é alterado. O aviso de DROP do Supabase não aparece aqui (não há DROP).

## Verificação

- `npx esbuild` (transform, sem resolver imports — sem `node_modules` no clone)
  passou em **19/19 arquivos** alterados/criados.
- Não houve teste ao vivo nem `npm run build`; o deploy no Netlify valida o
  build completo. A migration não foi executada contra o banco de produção.

## Passo a passo para aplicar

1. **Banco primeiro:** SQL Editor do Supabase → colar a migration
   `20261211160000_fase3_retencao_experimental.sql` → Run.
2. Extrair `thor-fase3-ui-ux-v1.zip` por cima de `D:\SISTEMAS\thor-bjj-flow-main\`
   (cumulativo: v12 + Fase 1 + Fase 2 + recorrente v2 + Fase 3). Se preferir patch
   em vez de zip: aplicar sobre o repo original — quem já aplicou qualquer versão
   via zip deve usar o **zip, não o patch**.
3. `npm run build` (ou `npm run dev`) para o Vite regenerar o `routeTree.gen.ts`
   e validar o build; depois o deploy no Netlify publica a nova versão web.
4. Conferir: Dashboard com "Alunos sumindo"; Alunos com a faixa desenhada;
   Contratos com filtros e botões de histórico/parcelas; `/experimental` abrindo
   sem login; `/app/experimentais` no menu; Relatórios com seletor de mês;
   Configurações com dados da academia e status das integrações.
5. Preencher a chave Pix e o WhatsApp em Configurações → Dados da academia.

## Como testar com segurança

- Experimental: abrir `/experimental` sem login, enviar um pedido de teste e
  conferir que aparece em `/app/experimentais`; enviar de novo com o mesmo
  telefone em menos de 24h deve ser recusado. Converter o pedido de teste e
  depois cancelar/excluir o aluno de teste.
- Retenção: conferir se a lista de "Alunos sumindo" faz sentido com a frequência
  real (um aluno que treinou ontem não pode aparecer).
- Relatórios: comparar "Recebido no mês" e "Receita prevista" com o Dashboard
  do mesmo mês — divergência é bug bloqueante (ver `src/lib/metricas.ts`).

## O que NÃO foi feito e por quê

- **Régua de cobrança, InfinitePay, portal do aluno, cadastro por link,
  graduação por mérito, turmas/grade e loja**: Fase 4, fora deste pacote.
- **Grade oficial de turmas e horários**: não existe no banco; a experimental
  pede turma de interesse e turno, e o horário exato é confirmado no contato.
- **Lembrete automático da experimental**: depende da automação de WhatsApp
  (Fase 4); por enquanto, lembrete manual em um clique.
- **Chamada por foto da turma**: descartada (a catraca já cobre presença).
- **Papéis Recepção e Financeiro**: continuam pendentes (só existem
  owner/admin/instructor no auth e no RLS) — ver relatório da Fase 2.
