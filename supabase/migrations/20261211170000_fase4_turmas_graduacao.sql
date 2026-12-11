-- ============================================================================
-- Thor BJJ Flow — Fase 4 (11/12/2026)
-- Turmas e grade de horários + graduação por mérito.
--
-- Somente aditiva: nenhuma tabela ou coluna existente é removida e nenhum
-- dado é alterado. Aplicar no SQL Editor do Supabase, depois da migration
-- da Fase 3 (20261211160000).
--
-- Itens do plano (Fase 4, itens 5 e 7):
--   5. Graduação por mérito: frequência acumulada + tempo de faixa
--      calculam quem está apto, com critérios configuráveis por faixa;
--      lista de graduação em lote, registro no histórico do aluno e
--      certificado com a arte da academia.
--   7. Turmas e grade de horários: Kids, iniciante, no-gi, competição e
--      demais turmas com professor, dias e horários; participação e
--      lotação por turma.
--
-- Limitações conhecidas (documentadas também nas telas):
--   a) Os checkins NÃO carregam turma: a participação por turma é
--      calculada pelos alunos VINCULADOS à turma (alunos.turma_id),
--      não pelo treino real em cada horário. Um aluno que treina em
--      duas turmas só conta na turma do seu vínculo.
--   b) O banco NÃO tinha data de início da faixa atual do aluno
--      (alunos.faixa é só o nome). Esta migration cria a coluna
--      alunos.data_inicio_faixa (nula para os alunos antigos) e a
--      aplicação passa a preenchê-la a cada graduação aplicada. Até
--      lá, o tempo de faixa é ESTIMADO: data da última graduação
--      registrada em historico_graduacoes, ou data de início do
--      contrato ativo, ou data de cadastro do aluno — nesta ordem.
--      A tela de Graduação deixa claro quando o tempo é aproximado.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Turmas (Fase 4 item 7).
--    dias_semana usa os códigos seg/ter/qua/qui/sex/sab/dom. Uma turma tem
--    um horário de início e fim (o mesmo em todos os dias da semana);
--    turmas com horários diferentes por dia devem ser cadastradas como
--    turmas separadas. capacidade_maxima é opcional: sem ela, a lotação
--    mostra só o número de alunos vinculados.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.turmas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  professor text,
  dias_semana text[] NOT NULL DEFAULT '{}',
  horario_inicio time,
  horario_fim time,
  capacidade_maxima integer CHECK (capacidade_maxima IS NULL OR capacidade_maxima > 0),
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Nomes de turma não se repetem entre as ativas (evita "Kids" e "kids"
-- como turmas diferentes). O índice é parcial: turmas inativas podem
-- repetir o nome de uma ativa antiga sem bloquear o cadastro.
CREATE UNIQUE INDEX IF NOT EXISTS turmas_nome_ativo_unique
  ON public.turmas (lower(btrim(nome)))
  WHERE ativa;

ALTER TABLE public.turmas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "turmas_select" ON public.turmas;
CREATE POLICY "turmas_select" ON public.turmas
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "turmas_write" ON public.turmas;
CREATE POLICY "turmas_write" ON public.turmas
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Vínculo aluno ↔ turma (Fase 4 item 7).
--    FK opcional: aluno sem turma fica com turma_id NULL (nenhum aluno
--    existente é alterado). ON DELETE SET NULL: excluir uma turma não
--    apaga alunos, só desvincuia.
-- ---------------------------------------------------------------------------
ALTER TABLE public.alunos
  ADD COLUMN IF NOT EXISTS turma_id uuid REFERENCES public.turmas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS alunos_turma_id_idx ON public.alunos (turma_id);

-- ---------------------------------------------------------------------------
-- 3. Data de início da faixa atual (ver limitação "b" no cabeçalho).
--    Nula para os alunos antigos: o tempo de faixa deles é estimado
--    (última graduação, contrato ativo ou cadastro) até a primeira
--    graduação aplicada pelo sistema, que preenche esta coluna.
-- ---------------------------------------------------------------------------
ALTER TABLE public.alunos
  ADD COLUMN IF NOT EXISTS data_inicio_faixa date;

-- ---------------------------------------------------------------------------
-- 4. Critérios de graduação por faixa (Fase 4 item 5).
--    Uma linha por faixa: frequência mínima acumulada (treinos desde o
--    início da faixa, ver item 5) e tempo mínimo de faixa em meses.
--    Valores iniciais são um ponto de partida — os professores definem
--    os valores oficiais na tela de Graduação (decisão 3 do plano).
--    A faixa Preta não tem próxima faixa: os critérios dela ficam em
--    zero e a graduação de graus da Preta continua manual.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.criterios_graduacao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  faixa text NOT NULL UNIQUE,
  frequencia_minima integer NOT NULL DEFAULT 0 CHECK (frequencia_minima >= 0),
  tempo_minimo_meses integer NOT NULL DEFAULT 0 CHECK (tempo_minimo_meses >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.criterios_graduacao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "criterios_select" ON public.criterios_graduacao;
CREATE POLICY "criterios_select" ON public.criterios_graduacao
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "criterios_write" ON public.criterios_graduacao;
CREATE POLICY "criterios_write" ON public.criterios_graduacao
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

INSERT INTO public.criterios_graduacao (faixa, frequencia_minima, tempo_minimo_meses)
VALUES
  ('Branca', 48, 6),
  ('Cinza', 48, 6),
  ('Amarela', 48, 6),
  ('Laranja', 48, 6),
  ('Verde', 48, 6),
  ('Azul', 96, 12),
  ('Roxa', 96, 12),
  ('Marrom', 120, 12),
  ('Preta', 0, 0)
ON CONFLICT (faixa) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Histórico de graduações (Fase 4 item 5).
--    Um registro por graduação aplicada (em lote ou individual): faixa
--    anterior, nova faixa, graus antes/depois, data e quem aplicou.
--    A data da última linha é a fonte mais confiável do início da faixa
--    atual do aluno (ver limitação "b").
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.historico_graduacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_aluno uuid NOT NULL REFERENCES public.alunos(id),
  faixa_anterior text NOT NULL,
  nova_faixa text NOT NULL,
  graus_anterior integer NOT NULL DEFAULT 0,
  graus_novos integer NOT NULL DEFAULT 0,
  data_graduacao date NOT NULL DEFAULT CURRENT_DATE,
  observacao text,
  criado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS historico_graduacoes_aluno_idx
  ON public.historico_graduacoes (id_aluno, data_graduacao DESC);

ALTER TABLE public.historico_graduacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "historico_grad_select" ON public.historico_graduacoes;
CREATE POLICY "historico_grad_select" ON public.historico_graduacoes
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "historico_grad_write" ON public.historico_graduacoes;
CREATE POLICY "historico_grad_write" ON public.historico_graduacoes
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));
