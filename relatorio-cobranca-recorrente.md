# Cobrança recorrente — contrato contínuo (evergreen)

Data: 11/12/2026 · Modelo aprovado pelo Lucas no mesmo dia.

## v2 (11/12/2026) — interruptor de renovação automática por contrato

Antes de aplicar o pacote, o Lucas pediu o interruptor na tela. Entregue
nesta versão (v2 — **use esta versão e ignore a v1**):

- Novo componente `src/components/renovacao-toggle.tsx`: switch por contrato
  que liga/desliga `contratos.renovacao_automatica` com confirmação
  explicando o efeito (desligar = para de gerar as cobranças dos próximos
  meses, a parcela do mês corrente continua devida; ligar = volta a gerar
  7 dias antes do vencimento — e, se o contrato tinha prazo, ele deixa de
  terminar na data_fim e passa a valer até ser cancelado).
- **Tela de Contratos:** nova coluna "Renovação" com o interruptor em cada
  linha. Só funciona para contratos ativos e vigentes; cancelado ou com
  prazo encerrado mostra o interruptor desabilitado (com o motivo no
  tooltip). O selo "Renovação automática" acompanha o interruptor na hora.
- **Ficha do aluno:** o mesmo interruptor no bloco "Contrato ativo", com a
  explicação da próxima cobrança quando está ligado.
- Nada na lógica da função geradora nem na migration mudou nesta versão.

## O problema que resolve

O trigger `gerar_parcelas_contrato` gera as parcelas do contrato inteiro de
uma só vez. Um contrato mensal gerava UMA parcela e acabava — o aluno sumia
do Financeiro no mês seguinte e a receita prevista caía.

## O modelo

- **Contrato mensal sem fidelidade (plano de 1 mês) = contrato contínuo.**
  Não tem fim: todo mês nasce uma cobrança nova, até o contrato ser cancelado.
- **Contratos com duração maior que 1 mês continuam como hoje** (parcelas do
  período todo geradas de uma vez). Perto do fim, a tela de Contratos mostra
  o botão **Renovar**, que encerra o contrato atual e cria a continuidade
  como mensal contínuo.
- **Próxima cobrança gerada 7 dias antes do vencimento** (ou em atraso, se a
  rotina falhar algum dia — a função gera mesmo assim).
- **Inadimplente continua gerando cobrança.** A dívida acumula enquanto o
  contrato está ativo; quem barra o acesso é a catraca (aluno em atraso).
- **Cancelamento vale do próximo ciclo:** a parcela do mês corrente já
  gerada permanece devida. Cancelar é o único freio da geração.

## O que mudou

### Banco — `supabase/migrations/20261211150000_cobranca_recorrente_evergreen.sql`

- `contratos.renovacao_automatica boolean` — true para contratos mensais
  ativos (plano de 1 mês) no backfill; false para os demais. Contratos novos
  de plano mensal já nascem com a flag ligada (cadastro de aluno e troca de
  plano).
- `contratos.data_cancelamento date` — registrada em todo cancelamento
  (tela de Contratos, ficha do aluno e troca de plano).
- `transacoes.competencia text` (`YYYY-MM`) — preenchida no backfill a
  partir da `data_vencimento` e, daqui para frente, por trigger
  (`trg_preencher_competencia`) em todo insert/update.
- **Trava contra duplicata:** índice único `(id_contrato, competencia)`.
  Se já existirem parcelas duplicadas no banco (ex.: do bug do trigger
  duplicado, corrigido em 23/11/2026), a migration NÃO falha: ela emite um
  WARNING listando os casos e pula a criação do índice. Limpe as duplicatas
  e crie o índice depois com:
  `CREATE UNIQUE INDEX idx_transacoes_contrato_competencia ON public.transacoes (id_contrato, competencia) WHERE id_contrato IS NOT NULL;`
- **`gerar_mensalidades_proximo_ciclo()`** — função SQL (SECURITY DEFINER,
  só `authenticated` pode executar) que gera a parcela do próximo mês para
  cada contrato contínuo ativo com vencimento a até 7 dias. Idempotente
  (guarda `NOT EXISTS` + índice único): rodar duas vezes não duplica nada.
  Retorna quantos contratos foram verificados, quantas parcelas foram
  geradas e o detalhe de cada uma. Dependentes de Plano Família não geram
  parcela própria (a cobrança fica no titular, como já era no trigger).

### Agendamento (pg_cron) — rodar à parte, depois da migration

1. Ativar a extensão (uma vez): Dashboard do Supabase → Database →
   Extensions → **pg_cron** — ou rodar no SQL Editor:
   `create extension if not exists pg_cron with schema extensions;`
2. Agendar a rotina diária (06:00 UTC = 03:00 em Brasília):

```sql
select cron.schedule(
  'gerar-mensalidades-proximo-ciclo',
  '0 6 * * *',
  $$select public.gerar_mensalidades_proximo_ciclo();$$
);
```

3. Conferir:
   - Agendamentos: `select * from cron.job;`
   - Execuções: `select * from cron.job_run_details order by start_time desc limit 10;`
   - Testar na hora: `select * from public.gerar_mensalidades_proximo_ciclo();`
   - Remover: `select cron.unschedule('gerar-mensalidades-proximo-ciclo');`

Se o pg_cron não estiver disponível no projeto, a alternativa é uma Edge
Function que chama a mesma função SQL + um agendador externo. O botão
manual no Financeiro continua funcionando como reforço.

### Telas

- **Contratos** — selo "Renovação automática" no plano; coluna de
  vencimento mostra "Contínuo", dia de vencimento e a próxima cobrança;
  contrato contínuo nunca aparece como "Ativo · vencido"; cancelado mostra
  a data do cancelamento; botão **Renovar** para contratos com prazo
  terminando em até 30 dias (abre o diálogo para escolher o plano mensal
  da continuidade); receita prevista usa a mesma fórmula do Dashboard.
- **Financeiro** — coluna **Competência** (ex.: dez/2026) em cada parcela
  (também na exportação e na ficha do aluno); botão **"Gerar mensalidades
  do mês"** no cabeçalho, que chama a função via RPC e informa quantas
  mensalidades foram geradas.
- **Dashboard** — receita prevista agora conta o contrato contínuo sempre
  (antes, um contrato mensal "vencia" no calendário e caía da previsão no
  mês seguinte). Contratos com prazo continuam contando só enquanto vigentes.
- **Cadastro de aluno / Troca de plano** — contrato novo de plano mensal já
  nasce contínuo; cancelamento registra a data.
- **Ficha do aluno** — cancelamento registra a data; parcelas mostram a
  competência.

## Como aplicar

1. **Banco primeiro:** no Supabase, Dashboard → SQL Editor → New query →
   cole o conteúdo de
   `supabase/migrations/20261211150000_cobranca_recorrente_evergreen.sql`
   → Run. Leia a saída: um NOTICE confirma o índice único; um WARNING
   lista duplicatas pré-existentes (se houver — ver acima).
2. **Agende o pg_cron** com o SQL da seção acima (ou deixe só o botão
   manual por enquanto).
3. **Código:** extraia o zip desta entrega por cima de
   `D:\SISTEMAS\thor-bjj-flow-main\`, rode `npm run build` e faça o deploy
   no Netlify.
4. **Confira:** Contratos mostra o selo "Renovação automática" nos mensais
   e a próxima cobrança; Financeiro mostra a competência e o botão de gerar.

## Como testar com segurança

1. **Antes de qualquer teste, faça um backup** (Supabase → Database →
   Backups) ou teste fora do horário de movimento.
2. **Contrato de teste:** crie um aluno de teste com plano mensal (1 mês),
   **data de início 20/10/2026 e dia de vencimento 15**. O trigger gera a
   primeira parcela com vencimento em 15/11 (o dia 15 de outubro já tinha
   passado na data de início). Confira que o contrato aparece com o selo
   "Renovação automática".
3. **Rode a função manualmente** no SQL Editor:
   `select * from public.gerar_mensalidades_proximo_ciclo();`
   → deve gerar a parcela do mês seguinte, com vencimento em 15/12 (o
   próximo vencimento está a 4 dias, dentro da janela de 7 dias).
   **Rode de novo em seguida:** o resultado deve ser `parcelas_geradas = 0`
   — prova de que não duplica. O botão "Gerar mensalidades do mês" no
   Financeiro faz a mesma chamada e mostra o mesmo resultado na tela.
4. **Cancele o contrato de teste** e rode a função de novo: nenhuma parcela
   nova para ele. A parcela do mês corrente permanece pendente (devida).
5. **Exclua o aluno de teste** no final (a exclusão remove contratos e
   parcelas dele).

## O que ficou pendente / decisões

- **Duplicatas pré-existentes:** se a migration emitir o WARNING, limpar
  manualmente e criar o índice único depois (SQL na seção "O que mudou").
- **Planos à vista de 1 mês:** o backfill marcou os contratos ativos de
  plano mensal à vista (1 mês) como contínuos também — a cada mês nasce uma
  cobrança nova com o valor cheio. Se algum plano de 1 mês for pontual e
  não deva renovar, desligue a renovação naquele contrato pelo interruptor
  na tela de Contratos ou na ficha do aluno (v2).
- **Troca de plano com "remover pendentes":** ao trocar de plano marcando
  "remover parcelas pendentes do contrato antigo", as parcelas pendentes do
  contrato antigo são apagadas (comportamento anterior, mantido). O
  cancelamento simples (tela de Contratos / ficha) NÃO apaga nada: a
  parcela do mês corrente permanece devida.
- **Régua de cobrança, InfinitePay e portal do aluno:** não entram aqui —
  são Fases 3–4. A cobrança gerada por esta rotina é a base que a régua e o
  link de pagamento vão usar depois.
