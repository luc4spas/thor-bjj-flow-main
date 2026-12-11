-- ============================================================================
-- Cobrança recorrente — contrato contínuo (evergreen)
-- Data: 11/12/2026
--
-- Problema: o trigger `gerar_parcelas_contrato` gera as parcelas do contrato
-- inteiro de uma só vez. Um contrato mensal gera UMA parcela e acaba — o
-- aluno "some" do Financeiro no mês seguinte.
--
-- Modelo aprovado (11/12/2026):
-- - Contrato mensal sem fidelidade (plano de 1 mês) vira CONTRATO CONTÍNUO:
--   sem data de fim efetiva; todo mês nasce uma cobrança nova, até o contrato
--   ser cancelado.
-- - Contratos com duração maior que 1 mês continuam como hoje (parcelas do
--   período todo geradas de uma vez). Na data_fim, a tela de Contratos
--   oferece "Renovar", criando a continuidade como contrato mensal contínuo.
-- - A próxima cobrança é gerada 7 dias antes do vencimento (ou em atraso,
--   se a rotina falhar algum dia — a função gera a parcela mesmo assim).
-- - Aluno inadimplente CONTINUA gerando cobrança; quem barra o acesso é a
--   catraca (aluno em atraso). O cancelamento é o único freio.
-- - Cancelamento vale a partir do próximo ciclo: a parcela do mês corrente,
--   se já gerada, permanece devida.
--
-- COMO APLICAR: rodar este arquivo inteiro no SQL Editor do Supabase
-- (Dashboard → SQL Editor → New query → colar → Run). Não-destrutiva:
-- só adiciona colunas/função/índice e preenche dados derivados. NÃO apaga
-- nem altera nenhum registro existente.
-- Depois, agendar a rotina diária com o pg_cron — ver o bloco comentado
-- no fim deste arquivo e o `relatorio-cobranca-recorrente.md`.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Contratos: flag de renovação automática + data de cancelamento
-- ---------------------------------------------------------------------------
ALTER TABLE public.contratos
  ADD COLUMN IF NOT EXISTS renovacao_automatica BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.contratos
  ADD COLUMN IF NOT EXISTS data_cancelamento DATE;

COMMENT ON COLUMN public.contratos.renovacao_automatica IS
  'true = contrato contínuo (evergreen): a cada mês nasce uma cobrança nova até o cancelamento. Contratos mensais sem fidelidade (plano de 1 mês).';
COMMENT ON COLUMN public.contratos.data_cancelamento IS
  'Data em que o contrato foi cancelado. A partir daí a rotina não gera mais parcelas; a parcela do mês corrente já gerada permanece devida.';

-- Backfill: contratos mensais ativos (plano de 1 mês) passam a contínuos.
-- Inclui planos à vista de 1 mês: a cada mês nasce uma cobrança nova com o
-- valor cheio (o aluno paga o mês adiantado). Se algum plano de 1 mês for
-- pontual e NÃO deva renovar, basta desligar a flag naquele contrato.
UPDATE public.contratos c
   SET renovacao_automatica = true
  FROM public.planos p
 WHERE c.id_plano = p.id
   AND p.duracao_meses = 1
   AND c.status = 'ativo'
   AND c.renovacao_automatica = false;

-- ---------------------------------------------------------------------------
-- 2. Transações: competência (YYYY-MM) da parcela
-- ---------------------------------------------------------------------------
ALTER TABLE public.transacoes
  ADD COLUMN IF NOT EXISTS competencia TEXT;

COMMENT ON COLUMN public.transacoes.competencia IS
  'Competência da parcela no formato YYYY-MM, derivada da data_vencimento. Uma parcela por contrato por competência.';

-- Backfill a partir da data_vencimento existente.
UPDATE public.transacoes
   SET competencia = to_char(data_vencimento, 'YYYY-MM')
 WHERE competencia IS NULL;

-- Preenche a competência automaticamente em todo insert/update futuro,
-- para nenhum caminho de código precisar lembrar de enviá-la.
CREATE OR REPLACE FUNCTION public.preencher_competencia()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.data_vencimento IS NOT NULL THEN
    NEW.competencia := to_char(NEW.data_vencimento, 'YYYY-MM');
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_preencher_competencia ON public.transacoes;
CREATE TRIGGER trg_preencher_competencia
BEFORE INSERT OR UPDATE OF data_vencimento ON public.transacoes
FOR EACH ROW EXECUTE FUNCTION public.preencher_competencia();

-- ---------------------------------------------------------------------------
-- 3. Trava contra duplicata: uma parcela por contrato por competência
--    Se já existirem duplicatas no banco (ex.: do bug do trigger duplicado,
--    corrigido em 23/11/2026), o índice NÃO é criado e um WARNING lista os
--    casos — limpar as duplicatas e rodar o CREATE INDEX depois.
--    A função geradora também tem guarda NOT EXISTS, então ela nunca
--    duplica nada mesmo sem o índice.
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_dup_count INT;
  v_dup_lista TEXT;
BEGIN
  SELECT COUNT(*) INTO v_dup_count
  FROM (
    SELECT id_contrato, competencia
      FROM public.transacoes
     WHERE id_contrato IS NOT NULL AND competencia IS NOT NULL
     GROUP BY id_contrato, competencia
    HAVING COUNT(*) > 1
  ) d;

  IF v_dup_count > 0 THEN
    SELECT string_agg(
      'contrato ' || id_contrato || ' competência ' || competencia || ' (' || qtd || 'x)',
      '; '
    ) INTO v_dup_lista
    FROM (
      SELECT id_contrato, competencia, COUNT(*) AS qtd
        FROM public.transacoes
       WHERE id_contrato IS NOT NULL AND competencia IS NOT NULL
       GROUP BY id_contrato, competencia
      HAVING COUNT(*) > 1
      ORDER BY competencia DESC
      LIMIT 20
    ) s;
    RAISE WARNING 'COBRANCA RECORRENTE: % grupo(s) de parcelas duplicadas (mesmo contrato, mesma competência). O índice único NÃO foi criado. Limpe as duplicatas e rode: CREATE UNIQUE INDEX idx_transacoes_contrato_competencia ON public.transacoes (id_contrato, competencia) WHERE id_contrato IS NOT NULL; Casos: %', v_dup_count, v_dup_lista;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transacoes_contrato_competencia
      ON public.transacoes (id_contrato, competencia)
      WHERE id_contrato IS NOT NULL;
    RAISE NOTICE 'COBRANCA RECORRENTE: índice único (id_contrato, competencia) criado — nenhuma duplicata pré-existente.';
  END IF;
END;
$do$;

-- ---------------------------------------------------------------------------
-- 4. Função geradora: gerar_mensalidades_proximo_ciclo()
--    - Para cada contrato ATIVO com renovacao_automatica, calcula o próximo
--      vencimento a partir da última parcela gerada (dia_vencimento do
--      aluno, respeitando o último dia do mês — ex.: dia 30 em fevereiro
--      vira 28/02).
--    - Gera a parcela do próximo mês SOMENTE se o vencimento estiver a até
--      7 dias (ou já passou, caso a rotina tenha falhado algum dia).
--    - Idempotente: a guarda NOT EXISTS (e o índice único, quando criado)
--      garante que rodar duas vezes não duplica nada.
--    - Dependentes de Plano Família não geram parcela própria (a cobrança
--      fica no titular — mesmo comportamento do trigger atual).
--    - Retorna quantos contratos foram verificados, quantas parcelas foram
--      geradas e o detalhe de cada uma (para o botão manual e os logs).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gerar_mensalidades_proximo_ciclo()
RETURNS TABLE (
  contratos_processados INT,
  parcelas_geradas INT,
  detalhes JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  r RECORD;
  v_ultimo_venc DATE;
  v_primeiro_venc DATE;
  v_mes_base DATE;
  v_mes_alvo DATE;
  v_ultimo_dia INT;
  v_prox_venc DATE;
  v_comp TEXT;
  v_valor NUMERIC(10,2);
  v_geradas INT := 0;
  v_processados INT := 0;
  v_lista JSONB := '[]'::jsonb;
BEGIN
  FOR r IN
    SELECT c.id, c.id_aluno, c.data_inicio, c.dia_vencimento, c.valor_total,
           p.duracao_meses
      FROM public.contratos c
      JOIN public.planos p ON p.id = c.id_plano
      JOIN public.alunos a ON a.id = c.id_aluno
     WHERE c.status = 'ativo'
       AND c.renovacao_automatica = true
       AND a.titular_id IS NULL
  LOOP
    v_processados := v_processados + 1;

    -- Último vencimento já gerado para este contrato.
    SELECT MAX(t.data_vencimento) INTO v_ultimo_venc
      FROM public.transacoes t
     WHERE t.id_contrato = r.id
       AND t.tipo = 'receita'
       AND t.categoria = 'Mensalidade';

    IF v_ultimo_venc IS NULL THEN
      -- Sem nenhuma parcela (não deveria acontecer: o trigger gera a
      -- primeira ao criar o contrato). Calcula o primeiro vencimento com
      -- a mesma regra do trigger e gera a partir dele.
      v_mes_base := date_trunc('month', r.data_inicio)::date;
      v_ultimo_dia := EXTRACT(DAY FROM (v_mes_base + interval '1 month - 1 day'))::int;
      v_primeiro_venc := v_mes_base + (LEAST(r.dia_vencimento, v_ultimo_dia) - 1);
      IF v_primeiro_venc < r.data_inicio THEN
        v_mes_base := (v_mes_base + interval '1 month')::date;
        v_ultimo_dia := EXTRACT(DAY FROM (v_mes_base + interval '1 month - 1 day'))::int;
        v_primeiro_venc := v_mes_base + (LEAST(r.dia_vencimento, v_ultimo_dia) - 1);
      END IF;
      -- Trata o primeiro vencimento como "último" para gerar o próximo ciclo.
      v_ultimo_venc := (v_primeiro_venc - interval '1 month')::date;
    END IF;

    -- Próximo vencimento: mesmo dia no mês seguinte, limitado ao último
    -- dia do mês.
    v_mes_alvo := (date_trunc('month', v_ultimo_venc) + interval '1 month')::date;
    v_ultimo_dia := EXTRACT(DAY FROM (v_mes_alvo + interval '1 month - 1 day'))::int;
    v_prox_venc := v_mes_alvo + (LEAST(r.dia_vencimento, v_ultimo_dia) - 1);

    -- Só gera se o vencimento está a até 7 dias (ou já passou = rotina
    -- atrasada). Assim a cobrança chega com antecedência para o lembrete.
    IF v_prox_venc > CURRENT_DATE + 7 THEN
      CONTINUE;
    END IF;

    v_comp := to_char(v_prox_venc, 'YYYY-MM');
    v_valor := ROUND(r.valor_total / GREATEST(r.duracao_meses, 1), 2);

    INSERT INTO public.transacoes
      (id_aluno, id_contrato, tipo, categoria, descricao, valor, data_vencimento, competencia, status)
    SELECT r.id_aluno, r.id, 'receita', 'Mensalidade',
           'Mensalidade — ' || to_char(v_prox_venc, 'MM/YYYY'),
           v_valor, v_prox_venc, v_comp, 'pendente'
     WHERE NOT EXISTS (
       SELECT 1 FROM public.transacoes t2
        WHERE t2.id_contrato = r.id AND t2.competencia = v_comp
     );

    IF FOUND THEN
      v_geradas := v_geradas + 1;
      v_lista := v_lista || jsonb_build_object(
        'id_contrato', r.id,
        'id_aluno', r.id_aluno,
        'competencia', v_comp,
        'vencimento', v_prox_venc,
        'valor', v_valor
      );
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_processados, v_geradas, v_lista;
END;
$function$;

COMMENT ON FUNCTION public.gerar_mensalidades_proximo_ciclo() IS
  'Gera a parcela do próximo mês para cada contrato contínuo (renovacao_automatica) ativo, quando o vencimento está a até 7 dias. Idempotente — pode rodar todo dia sem duplicar. Chamada pelo pg_cron (diário) e pelo botão "Gerar mensalidades do mês" no Financeiro.';

-- Só usuários logados podem executar (a função é SECURITY DEFINER, então
-- ela consegue inserir em transacoes mesmo com o RLS ativo).
REVOKE EXECUTE ON FUNCTION public.gerar_mensalidades_proximo_ciclo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gerar_mensalidades_proximo_ciclo() TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Agendamento diário com pg_cron (RODAR À PARTE, DEPOIS da migration)
--    1) Ativar a extensão (uma vez): Dashboard → Database → Extensions →
--       pg_cron — ou rodar: create extension if not exists pg_cron with schema extensions;
--    2) Agendar (06:00 UTC = 03:00 no horário de Brasília):
--
--    select cron.schedule(
--      'gerar-mensalidades-proximo-ciclo',
--      '0 6 * * *',
--      $$select public.gerar_mensalidades_proximo_ciclo();$$
--    );
--
--    Conferir os agendamentos:  select * from cron.job;
--    Conferir as execuções:     select * from cron.job_run_details order by start_time desc limit 10;
--    Remover o agendamento:     select cron.unschedule('gerar-mensalidades-proximo-ciclo');
--
--    Se o pg_cron não estiver disponível no projeto, a alternativa é uma
--    Edge Function que chama a mesma função SQL + um agendador externo
--    (o botão manual no Financeiro continua funcionando como reforço).
-- ---------------------------------------------------------------------------
