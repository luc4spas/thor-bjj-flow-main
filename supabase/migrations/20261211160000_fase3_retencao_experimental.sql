-- ============================================================================
-- Thor BJJ Flow — Fase 3 (11/12/2026)
-- Retenção (alerta de aluno sumindo), aula experimental, relatórios e
-- gestão de planos / dados da academia.
--
-- Somente aditiva: nenhuma tabela ou coluna existente é removida e nenhum
-- dado é alterado. Aplicar no SQL Editor do Supabase, depois do pacote
-- da cobrança recorrente (20261211150000).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Planos: flag de ativo (desativar em vez de excluir, Fase 3 item 6).
--    Plano desativado não aparece para novos contratos, mas o histórico
--    (contratos e parcelas antigas) é preservado.
-- ---------------------------------------------------------------------------
ALTER TABLE public.planos
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------------------
-- 2. Dados da academia (Fase 3 item 6): chave Pix e WhatsApp usados nas
--    mensagens de cobrança (régua, Fase 4) e na página da aula experimental.
--    Tabela de linha única (id = 1). Valores começam vazios — o Lucas
--    preenche na tela de Configurações; nada é inventado aqui.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.configuracoes_academia (
  id integer PRIMARY KEY CHECK (id = 1),
  nome_academia text NOT NULL DEFAULT 'Thor BJJ CF',
  chave_pix text,
  whatsapp text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.configuracoes_academia ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cfg_academia_select" ON public.configuracoes_academia;
CREATE POLICY "cfg_academia_select" ON public.configuracoes_academia
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "cfg_academia_write" ON public.configuracoes_academia;
CREATE POLICY "cfg_academia_write" ON public.configuracoes_academia
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

INSERT INTO public.configuracoes_academia (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Aulas experimentais (Fase 3 item 4).
--    Não há tabela de turmas no banco (ver relatório da Fase 2), então a
--    turma de interesse é um texto com valores controlados na aplicação
--    (Kids, Iniciante, Adulto, No-Gi, Competição, Não sei ainda).
--    O insert público NÃO tem policy para anon: ele passa pela função
--    SECURITY DEFINER abaixo, que valida e limita repetição.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.aulas_experimentais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  telefone text NOT NULL,
  email text,
  data_nascimento date,
  turma_interesse text NOT NULL DEFAULT 'Não sei ainda',
  dia_preferido date,
  horario_preferido text,
  mensagem text,
  status text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'aprovada', 'reagendada', 'convertida', 'cancelada')),
  dia_reagendado date,
  horario_reagendado text,
  id_aluno uuid REFERENCES public.alunos(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.aulas_experimentais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "exp_select" ON public.aulas_experimentais;
CREATE POLICY "exp_select" ON public.aulas_experimentais
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "exp_write" ON public.aulas_experimentais;
CREATE POLICY "exp_write" ON public.aulas_experimentais
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

-- Pedido público de aula experimental, chamado pela página /experimental
-- com a anon key. Valida os dados e barra repetição (mesmo telefone com
-- pedido nas últimas 24h) para dificultar spam. Não expõe a tabela a anon.
CREATE OR REPLACE FUNCTION public.solicitar_aula_experimental(
  p_nome text,
  p_telefone text,
  p_email text DEFAULT NULL,
  p_data_nascimento date DEFAULT NULL,
  p_turma_interesse text DEFAULT 'Não sei ainda',
  p_dia_preferido date DEFAULT NULL,
  p_horario_preferido text DEFAULT NULL,
  p_mensagem text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_id uuid;
  v_tel text;
BEGIN
  IF p_nome IS NULL OR length(btrim(p_nome)) < 2 THEN
    RAISE EXCEPTION 'Informe o nome completo.';
  END IF;

  v_tel := regexp_replace(COALESCE(p_telefone, ''), '\D', '', 'g');
  IF length(v_tel) < 10 THEN
    RAISE EXCEPTION 'Informe um telefone com DDD válido.';
  END IF;

  IF p_dia_preferido IS NOT NULL AND p_dia_preferido < CURRENT_DATE THEN
    RAISE EXCEPTION 'O dia preferido não pode ser no passado.';
  END IF;

  IF p_turma_interesse NOT IN ('Kids', 'Iniciante', 'Adulto', 'No-Gi', 'Competição', 'Não sei ainda') THEN
    RAISE EXCEPTION 'Turma de interesse inválida.';
  END IF;

  -- Anti-spam simples: mesmo telefone com pedido nas últimas 24h.
  IF EXISTS (
    SELECT 1 FROM public.aulas_experimentais
    WHERE regexp_replace(telefone, '\D', '', 'g') = v_tel
      AND created_at >= now() - interval '24 hours'
  ) THEN
    RAISE EXCEPTION 'Já existe um pedido com este telefone nas últimas 24h. Aguarde o contato da academia.';
  END IF;

  INSERT INTO public.aulas_experimentais
    (nome, telefone, email, data_nascimento, turma_interesse, dia_preferido, horario_preferido, mensagem)
  VALUES
    (btrim(p_nome), v_tel, NULLIF(btrim(COALESCE(p_email, '')), ''), p_data_nascimento,
     p_turma_interesse, p_dia_preferido, NULLIF(btrim(COALESCE(p_horario_preferido, '')), ''),
     NULLIF(btrim(COALESCE(p_mensagem, '')), ''))
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.solicitar_aula_experimental(text, text, text, date, text, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.solicitar_aula_experimental(text, text, text, date, text, date, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Contatos de retenção (Fase 3 item 1): registro do contato feito com
--    o aluno que sumiu (WhatsApp, ligação ou presencial). O alerta em si
--    é calculado na aplicação a partir dos checkins — ver src/lib/retencao.ts.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contatos_retencao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_aluno uuid NOT NULL REFERENCES public.alunos(id),
  canal text NOT NULL DEFAULT 'whatsapp'
    CHECK (canal IN ('whatsapp', 'ligacao', 'presencial', 'outro')),
  observacao text,
  criado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.contatos_retencao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contatos_ret_select" ON public.contatos_retencao;
CREATE POLICY "contatos_ret_select" ON public.contatos_retencao
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "contatos_ret_write" ON public.contatos_retencao;
CREATE POLICY "contatos_ret_write" ON public.contatos_retencao
  FOR ALL TO authenticated USING (true);
