-- Portal: foto de perfil do aluno e edição dos dados de contato.
--
-- 1. Coluna alunos.foto_url guarda o endereço público da foto.
-- 2. Bucket storage "fotos-alunos" (leitura pública) para as fotos do
--    portal. O upload é feito pelo aluno com a chave pública, restrito
--    ao bucket; a gravação da URL no cadastro passa pela função segura
--    portal_salvar_foto, que valida a sessão do portal.
-- 3. portal_atualizar_perfil: o aluno edita só telefone e e-mail.
--    Nome, CPF, nascimento e faixa continuam só na recepção.
-- 4. portal_dados passa a devolver foto_url.

ALTER TABLE public.alunos ADD COLUMN IF NOT EXISTS foto_url text;

INSERT INTO storage.buckets (id, name, public)
VALUES ('fotos-alunos', 'fotos-alunos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Leitura publica fotos-alunos" ON storage.objects;
CREATE POLICY "Leitura publica fotos-alunos"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'fotos-alunos');

DROP POLICY IF EXISTS "Upload fotos-alunos" ON storage.objects;
CREATE POLICY "Upload fotos-alunos"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'fotos-alunos');

DROP POLICY IF EXISTS "Atualizar fotos-alunos" ON storage.objects;
CREATE POLICY "Atualizar fotos-alunos"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'fotos-alunos')
  WITH CHECK (bucket_id = 'fotos-alunos');

DROP POLICY IF EXISTS "Excluir fotos-alunos" ON storage.objects;
CREATE POLICY "Excluir fotos-alunos"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'fotos-alunos');

-- Salva a URL da foto no cadastro do próprio aluno da sessão.
CREATE OR REPLACE FUNCTION public.portal_salvar_foto(
  p_matricula integer,
  p_token text,
  p_foto_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_sessao_id uuid;
BEGIN
  IF p_matricula IS NULL OR p_token IS NULL OR btrim(p_token) = ''
     OR p_foto_url IS NULL OR btrim(p_foto_url) = '' THEN
    RAISE EXCEPTION 'Dados inválidos.';
  END IF;

  IF p_foto_url NOT LIKE '%/storage/v1/object/public/fotos-alunos/%' THEN
    RAISE EXCEPTION 'URL de foto inválida.';
  END IF;

  SELECT s.id INTO v_sessao_id
    FROM public.portal_sessoes s
   WHERE s.matricula = p_matricula
     AND s.token_hash = encode(digest(p_token, 'sha256'), 'hex')
     AND s.expires_at > now();

  IF v_sessao_id IS NULL THEN
    RAISE EXCEPTION 'Sessão expirada. Entre novamente.';
  END IF;

  UPDATE public.portal_sessoes SET last_used_at = now() WHERE id = v_sessao_id;

  UPDATE public.alunos SET foto_url = p_foto_url WHERE matricula = p_matricula;
END;
$$;

REVOKE ALL ON FUNCTION public.portal_salvar_foto(integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_salvar_foto(integer, text, text) TO anon, authenticated;

-- Atualiza telefone e e-mail do próprio aluno da sessão.
CREATE OR REPLACE FUNCTION public.portal_atualizar_perfil(
  p_matricula integer,
  p_token text,
  p_telefone text,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_sessao_id uuid;
  v_tel text;
  v_email text;
BEGIN
  IF p_matricula IS NULL OR p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'Sessão expirada. Entre novamente.';
  END IF;

  v_tel := regexp_replace(COALESCE(p_telefone, ''), '\D', '', 'g');
  IF length(v_tel) NOT IN (10, 11) THEN
    RAISE EXCEPTION 'Informe um telefone com DDD válido.';
  END IF;

  v_email := NULLIF(btrim(COALESCE(p_email, '')), '');
  IF v_email IS NOT NULL AND v_email NOT LIKE '%@%.%' THEN
    RAISE EXCEPTION 'Informe um e-mail válido.';
  END IF;

  SELECT s.id INTO v_sessao_id
    FROM public.portal_sessoes s
   WHERE s.matricula = p_matricula
     AND s.token_hash = encode(digest(p_token, 'sha256'), 'hex')
     AND s.expires_at > now();

  IF v_sessao_id IS NULL THEN
    RAISE EXCEPTION 'Sessão expirada. Entre novamente.';
  END IF;

  UPDATE public.portal_sessoes SET last_used_at = now() WHERE id = v_sessao_id;

  UPDATE public.alunos
     SET telefone = v_tel,
         email = v_email
   WHERE matricula = p_matricula;

  RETURN jsonb_build_object('telefone', v_tel, 'email', v_email);
END;
$$;

REVOKE ALL ON FUNCTION public.portal_atualizar_perfil(integer, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_atualizar_perfil(integer, text, text, text) TO anon, authenticated;

-- portal_dados passa a devolver foto_url (mesmo corpo da migration
-- 20261211180000, só com o campo novo).
CREATE OR REPLACE FUNCTION public.portal_dados(p_matricula integer, p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_sessao record;
  v_aluno record;
  v_freq_mes integer;
  v_dias_mes integer;
  v_datas_mes text[];
  v_prox record;
  v_em_aberto numeric;
  v_chave_pix text;
  v_whatsapp text;
  v_termo record;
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

  SELECT a.id, a.nome, a.faixa, a.graus, a.matricula, a.created_at, a.foto_url,
         a.telefone, a.email,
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

  SELECT chave_pix, whatsapp INTO v_chave_pix, v_whatsapp
    FROM public.configuracoes_academia WHERE id = 1;

  SELECT ta.texto_termo, ta.termo_versao, ta.assinatura_nome, ta.data_assinatura
    INTO v_termo
    FROM public.termo_assinaturas ta
   WHERE ta.id_aluno = v_aluno.id
   ORDER BY ta.data_assinatura DESC NULLS LAST, ta.created_at DESC
   LIMIT 1;

  v_inicio := COALESCE(v_aluno.inicio_treino, v_aluno.created_at::date);
  v_plano := v_aluno.plano_ativo;

  RETURN jsonb_build_object(
    'nome', v_aluno.nome,
    'matricula', v_aluno.matricula,
    'faixa', v_aluno.faixa,
    'graus', v_aluno.graus,
    'plano_ativo', v_plano,
    'inicio_treino', v_inicio,
    'foto_url', v_aluno.foto_url,
    'telefone', v_aluno.telefone,
    'email', v_aluno.email,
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
    'chave_pix', v_chave_pix,
    'whatsapp_academia', v_whatsapp,
    'termo', CASE WHEN v_termo.texto_termo IS NULL THEN NULL ELSE jsonb_build_object(
      'texto_termo', v_termo.texto_termo,
      'termo_versao', v_termo.termo_versao,
      'assinatura_nome', v_termo.assinatura_nome,
      'data_assinatura', v_termo.data_assinatura
    ) END
  );
END;
$$;
