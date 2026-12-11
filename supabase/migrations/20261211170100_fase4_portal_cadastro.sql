-- ============================================================================
-- Thor BJJ Flow — Fase 4 (11/12/2026)
-- Portal do aluno + cadastro por link com termo digital.
--
-- Somente aditiva: nenhuma tabela, coluna ou policy existente é alterada
-- e nenhum dado é modificado. Aplicar no SQL Editor do Supabase.
--
-- MODELO DE ACESSO (portal):
-- Os alunos NÃO têm login no Supabase Auth, então não há senha nem
-- enfraquecimento de RLS: as tabelas abaixo NÃO têm policy para anon e
-- NUNCA são lidas diretamente pelo cliente. Todo acesso público passa
-- por funções SECURITY DEFINER, que validam e devolvem só os dados do
-- próprio aluno:
--   * portal_verificar(matricula, telefone_ou_cpf) — confere a
--     matrícula com o telefone ou CPF cadastrado (do aluno ou, para
--     kids, do responsável) e cria uma sessão efêmera (12h) em
--     portal_sessoes, devolvendo um token aleatório (uuid). O token é
--     guardado em hash (sha256) no banco; o valor original só existe
--     na memória do navegador (React state, nunca localStorage).
--   * portal_dados(matricula, token) — valida a sessão e devolve um
--     único JSON com frequência do mês, próxima mensalidade, chave Pix
--     e faixa/tempo de treino. Sessão inválida ou expirada = erro.
--   * portal_encerrar(matricula, token) — apaga a sessão (botão Sair).
-- A chave Pix devolvida é a mesma impressa em qualquer cobrança: dado
-- de pagamento público da academia, não credencial.
-- Limitação conhecida: não há contagem de tentativas de login nesta
-- migration; a verificação exige matrícula + telefone/CPF, mas tentativas
-- repetidas não são bloqueadas no banco. Se houver abuso, bloquear por
-- Edge Function/rate limit antes de expor o portal publicamente.
--
-- TERMO DIGITAL:
-- O texto do termo vive no app (src/lib/portal.ts, TERMO_TEXTO) e é
-- enviado junto com o cadastro; o banco guarda o SNAPSHOT do texto
-- assinado em cadastros_pendentes.termo_texto, para o documento nunca
-- mudar depois de assinado. Na aprovação, a recepção cria o aluno e o
-- termo é copiado para termo_assinaturas (vínculo permanente aluno <->
-- termo), que é o que a ficha do aluno exibe.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Sessões efêmeras do portal (só as funções SECURITY DEFINER tocam).
--    Sem policies para anon/authenticated: RLS ligada e nenhuma policy =
--    ninguém lê/escreve direto; só as funções abaixo (definer) acessam.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_sessoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  matricula integer NOT NULL,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.portal_sessoes ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS portal_sessoes_token_hash_idx
  ON public.portal_sessoes (token_hash);
CREATE INDEX IF NOT EXISTS portal_sessoes_expires_idx
  ON public.portal_sessoes (expires_at);

-- ---------------------------------------------------------------------------
-- 2. Cadastros pendentes (cadastro por link público).
--    O insert público NÃO tem policy para anon: passa pela função
--    SECURITY DEFINER enviar_cadastro_pendente, que valida e limita
--    repetição. Leitura/escrita interna só para a equipe autenticada;
--    alteração de status (aprovar/recusar) só para owner/admin.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cadastros_pendentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  cpf text,
  telefone text NOT NULL,
  email text,
  data_nascimento date,
  faixa text,
  responsavel_nome text,
  responsavel_cpf text,
  responsavel_telefone text,
  responsavel_email text,
  termo_texto text NOT NULL,
  termo_versao text NOT NULL DEFAULT '2026-12-11 v1',
  termo_aceito boolean NOT NULL DEFAULT false,
  assinatura_nome text NOT NULL,
  data_assinatura timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'aprovado', 'recusado')),
  id_aluno uuid REFERENCES public.alunos(id),
  observacao_recusa text,
  analisado_por uuid,
  analisado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cadastros_pendentes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cad_pend_select" ON public.cadastros_pendentes;
CREATE POLICY "cad_pend_select" ON public.cadastros_pendentes
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "cad_pend_write" ON public.cadastros_pendentes;
CREATE POLICY "cad_pend_write" ON public.cadastros_pendentes
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

CREATE INDEX IF NOT EXISTS cadastros_pendentes_status_idx
  ON public.cadastros_pendentes (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Termos assinados (documento permanente, vinculado ao aluno).
--    Criado pela recepção no momento da aprovação do cadastro. A ficha
--    do aluno lê esta tabela. Imutável por regra de uso: a aplicação
--    nunca edita um termo assinado; uma nova assinatura cria nova linha.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.termo_assinaturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_aluno uuid NOT NULL REFERENCES public.alunos(id),
  id_cadastro uuid REFERENCES public.cadastros_pendentes(id),
  texto_termo text NOT NULL,
  termo_versao text NOT NULL DEFAULT '2026-12-11 v1',
  assinatura_nome text NOT NULL,
  data_assinatura timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.termo_assinaturas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "termo_ass_select" ON public.termo_assinaturas;
CREATE POLICY "termo_ass_select" ON public.termo_assinaturas
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "termo_ass_write" ON public.termo_assinaturas;
CREATE POLICY "termo_ass_write" ON public.termo_assinaturas
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

CREATE INDEX IF NOT EXISTS termo_assinaturas_aluno_idx
  ON public.termo_assinaturas (id_aluno, data_assinatura DESC);

-- ---------------------------------------------------------------------------
-- 4. portal_verificar — matrícula + telefone (ou CPF) => sessão (12h).
--    Aceita o telefone/CPF do próprio aluno ou do responsável (kids).
--    Erro genérico de propósito: não revela se a matrícula existe.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.portal_verificar(
  p_matricula integer,
  p_segredo text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_aluno record;
  v_seg text;
  v_token text;
  v_ok boolean := false;
BEGIN
  IF p_matricula IS NULL THEN
    RAISE EXCEPTION 'Informe a matrícula e o telefone ou CPF.';
  END IF;

  v_seg := regexp_replace(COALESCE(p_segredo, ''), '\D', '', 'g');
  IF length(v_seg) < 10 THEN
    RAISE EXCEPTION 'Informe a matrícula e o telefone ou CPF.';
  END IF;

  SELECT a.id, a.nome, a.telefone, a.cpf, a.id_responsavel,
         r.telefone AS resp_telefone, r.cpf AS resp_cpf
    INTO v_aluno
    FROM public.alunos a
    LEFT JOIN public.responsaveis r ON r.id = a.id_responsavel
   WHERE a.matricula = p_matricula;

  IF v_aluno.id IS NULL THEN
    RAISE EXCEPTION 'Matrícula ou telefone/CPF não conferem. Confira os dados ou fale com a recepção.';
  END IF;

  v_ok :=
    regexp_replace(COALESCE(v_aluno.telefone, ''), '\D', '', 'g') = v_seg
    OR regexp_replace(COALESCE(v_aluno.cpf, ''), '\D', '', 'g') = v_seg
    OR regexp_replace(COALESCE(v_aluno.resp_telefone, ''), '\D', '', 'g') = v_seg
    OR regexp_replace(COALESCE(v_aluno.resp_cpf, ''), '\D', '', 'g') = v_seg;

  IF NOT v_ok THEN
    RAISE EXCEPTION 'Matrícula ou telefone/CPF não conferem. Confira os dados ou fale com a recepção.';
  END IF;

  -- Limpeza das sessões vencidas (não acumula lixo de tokens antigos).
  DELETE FROM public.portal_sessoes WHERE expires_at <= now();

  v_token := gen_random_uuid()::text;

  INSERT INTO public.portal_sessoes (matricula, token_hash, expires_at)
  VALUES (
    p_matricula,
    encode(digest(v_token, 'sha256'), 'hex'),
    now() + interval '12 hours'
  );

  RETURN jsonb_build_object(
    'token', v_token,
    'matricula', p_matricula,
    'nome', v_aluno.nome
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.portal_verificar(integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_verificar(integer, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. portal_dados — valida a sessão e devolve o painel do aluno (JSON).
--    Só os dados do próprio aluno: frequência do mês (checkins da
--    catraca), próxima mensalidade (transacoes pendentes do contrato
--    ativo), chave Pix da academia e faixa/tempo de treino.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.portal_dados(
  p_matricula integer,
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sessao record;
  v_aluno record;
  v_freq_mes integer;
  v_dias_mes integer;
  v_datas_mes text[];
  v_prox record;
  v_em_aberto numeric;
  v_chave_pix text;
  v_plano text;
  v_inicio date;
BEGIN
  IF p_matricula IS NULL OR p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'Sessão expirada. Entre novamente.';
  END IF;

  SELECT s.id INTO v_sessao
    FROM public.portal_sessoes s
   WHERE s.matricula = p_matricula
     AND s.token_hash = encode(digest(p_token, 'sha256'), 'hex')
     AND s.expires_at > now();

  IF v_sessao.id IS NULL THEN
    RAISE EXCEPTION 'Sessão expirada. Entre novamente.';
  END IF;

  UPDATE public.portal_sessoes SET last_used_at = now() WHERE id = v_sessao.id;

  SELECT a.id, a.nome, a.faixa, a.graus, a.matricula, a.created_at,
         (SELECT MIN(c.data_inicio) FROM public.contratos c WHERE c.id_aluno = a.id) AS inicio_treino,
         (SELECT p.nome FROM public.contratos c
           JOIN public.planos p ON p.id = c.id_plano
          WHERE c.id_aluno = a.id AND c.status = 'ativo'
          ORDER BY c.data_inicio DESC LIMIT 1) AS plano_ativo
    INTO v_aluno
    FROM public.alunos a
   WHERE a.matricula = p_matricula;

  IF v_aluno.id IS NULL THEN
    RAISE EXCEPTION 'Sessão expirada. Entre novamente.';
  END IF;

  SELECT count(*), count(DISTINCT data_hora::date),
         COALESCE(array_agg(DISTINCT (data_hora::date)::text ORDER BY (data_hora::date)::text), '{}')
    INTO v_freq_mes, v_dias_mes, v_datas_mes
    FROM public.checkins
   WHERE id_aluno = v_aluno.id
     AND date_trunc('month', data_hora) = date_trunc('month', now());

  SELECT t.valor, t.data_vencimento, t.descricao, t.competencia
    INTO v_prox
    FROM public.transacoes t
   WHERE t.id_aluno = v_aluno.id
     AND t.tipo = 'receita'
     AND t.status = 'pendente'
   ORDER BY t.data_vencimento ASC
   LIMIT 1;

  SELECT COALESCE(sum(valor), 0) INTO v_em_aberto
    FROM public.transacoes
   WHERE id_aluno = v_aluno.id
     AND tipo = 'receita'
     AND status = 'pendente';

  SELECT chave_pix INTO v_chave_pix
    FROM public.configuracoes_academia WHERE id = 1;

  v_inicio := COALESCE(v_aluno.inicio_treino, v_aluno.created_at::date);
  v_plano := v_aluno.plano_ativo;

  RETURN jsonb_build_object(
    'nome', v_aluno.nome,
    'matricula', v_aluno.matricula,
    'faixa', v_aluno.faixa,
    'graus', v_aluno.graus,
    'plano_ativo', v_plano,
    'inicio_treino', v_inicio,
    'frequencia_mes', jsonb_build_object(
      'treinos', COALESCE(v_freq_mes, 0),
      'dias_distintos', COALESCE(v_dias_mes, 0),
      'datas', COALESCE(to_jsonb(v_datas_mes), '[]'::jsonb)
    ),
    'proxima_mensalidade', CASE WHEN v_prox.valor IS NULL THEN NULL ELSE jsonb_build_object(
      'valor', v_prox.valor,
      'data_vencimento', v_prox.data_vencimento,
      'descricao', v_prox.descricao,
      'competencia', v_prox.competencia,
      'atrasada', v_prox.data_vencimento < CURRENT_DATE
    ) END,
    'em_aberto_total', v_em_aberto,
    'chave_pix', v_chave_pix
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.portal_dados(integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_dados(integer, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. portal_encerrar — apaga a sessão (botão Sair do portal).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.portal_encerrar(
  p_matricula integer,
  p_token text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  DELETE FROM public.portal_sessoes
   WHERE matricula = p_matricula
     AND token_hash = encode(digest(COALESCE(p_token, ''), 'sha256'), 'hex');
END;
$function$;

REVOKE ALL ON FUNCTION public.portal_encerrar(integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_encerrar(integer, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. enviar_cadastro_pendente — cadastro por link + termo assinado.
--    Valida os dados, exige o aceite do termo e a assinatura digitada e
--    barra repetição (mesmo telefone com cadastro nas últimas 24h).
--    Menor de 18 anos exige os dados do responsável. O texto do termo
--    chega como parâmetro (snapshot do que foi exibido na tela) e fica
--    guardado para sempre em termo_texto.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enviar_cadastro_pendente(
  p_nome text,
  p_telefone text,
  p_termo_texto text,
  p_termo_aceito boolean,
  p_assinatura_nome text,
  p_cpf text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_data_nascimento date DEFAULT NULL,
  p_faixa text DEFAULT NULL,
  p_responsavel_nome text DEFAULT NULL,
  p_responsavel_cpf text DEFAULT NULL,
  p_responsavel_telefone text DEFAULT NULL,
  p_responsavel_email text DEFAULT NULL,
  p_termo_versao text DEFAULT '2026-12-11 v1'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_id uuid;
  v_tel text;
  v_idade integer;
BEGIN
  IF p_nome IS NULL OR length(btrim(p_nome)) < 2 THEN
    RAISE EXCEPTION 'Informe o nome completo.';
  END IF;

  v_tel := regexp_replace(COALESCE(p_telefone, ''), '\D', '', 'g');
  IF length(v_tel) < 10 THEN
    RAISE EXCEPTION 'Informe um telefone com DDD válido.';
  END IF;

  IF p_data_nascimento IS NOT NULL AND p_data_nascimento > CURRENT_DATE THEN
    RAISE EXCEPTION 'A data de nascimento não pode ser no futuro.';
  END IF;

  IF p_faixa IS NOT NULL AND p_faixa NOT IN
    ('Branca', 'Cinza', 'Amarela', 'Laranja', 'Verde', 'Azul', 'Roxa', 'Marrom', 'Preta') THEN
    RAISE EXCEPTION 'Faixa inválida.';
  END IF;

  IF p_termo_texto IS NULL OR length(btrim(p_termo_texto)) < 50 THEN
    RAISE EXCEPTION 'O texto do termo não foi enviado. Recarregue a página e tente novamente.';
  END IF;

  IF NOT COALESCE(p_termo_aceito, false) THEN
    RAISE EXCEPTION 'É preciso aceitar o termo de responsabilidade para enviar o cadastro.';
  END IF;

  IF p_assinatura_nome IS NULL OR length(btrim(p_assinatura_nome)) < 2 THEN
    RAISE EXCEPTION 'Digite o nome completo como assinatura do termo.';
  END IF;

  -- Menor de 18 anos: responsável obrigatório.
  IF p_data_nascimento IS NOT NULL THEN
    v_idade := date_part('year', age(CURRENT_DATE, p_data_nascimento))::integer;
    IF v_idade < 18 AND (p_responsavel_nome IS NULL OR length(btrim(p_responsavel_nome)) < 2) THEN
      RAISE EXCEPTION 'Para menores de 18 anos, informe o nome do responsável.';
    END IF;
  END IF;

  -- Anti-spam simples: mesmo telefone com cadastro nas últimas 24h.
  IF EXISTS (
    SELECT 1 FROM public.cadastros_pendentes
    WHERE regexp_replace(telefone, '\D', '', 'g') = v_tel
      AND created_at >= now() - interval '24 hours'
  ) THEN
    RAISE EXCEPTION 'Já existe um cadastro com este telefone nas últimas 24h. Fale com a recepção.';
  END IF;

  INSERT INTO public.cadastros_pendentes
    (nome, cpf, telefone, email, data_nascimento, faixa,
     responsavel_nome, responsavel_cpf, responsavel_telefone, responsavel_email,
     termo_texto, termo_versao, termo_aceito, assinatura_nome)
  VALUES
    (btrim(p_nome),
     NULLIF(regexp_replace(COALESCE(p_cpf, ''), '\D', '', 'g'), ''),
     v_tel,
     NULLIF(btrim(COALESCE(p_email, '')), ''),
     p_data_nascimento,
     p_faixa,
     NULLIF(btrim(COALESCE(p_responsavel_nome, '')), ''),
     NULLIF(regexp_replace(COALESCE(p_responsavel_cpf, ''), '\D', '', 'g'), ''),
     NULLIF(regexp_replace(COALESCE(p_responsavel_telefone, ''), '\D', '', 'g'), ''),
     NULLIF(btrim(COALESCE(p_responsavel_email, '')), ''),
     p_termo_texto, p_termo_versao, true, btrim(p_assinatura_nome))
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.enviar_cadastro_pendente(text, text, text, boolean, text, text, text, date, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enviar_cadastro_pendente(text, text, text, boolean, text, text, text, date, text, text, text, text, text, text) TO anon, authenticated;
