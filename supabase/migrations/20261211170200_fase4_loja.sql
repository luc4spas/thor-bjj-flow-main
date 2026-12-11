-- ============================================================================
-- Thor BJJ Flow — Fase 4 (11/12/2026)
-- Loja da academia (item 8 do plano — OPCIONAL, aprovado para entrar).
--
-- Somente aditiva: nenhuma tabela, coluna ou policy existente é alterada
-- e nenhum dado é modificado. Aplicar no SQL Editor do Supabase, depois
-- das migrations da Fase 4 (20261211170000 e 20261211170100).
--
-- MODELO:
--   produtos          — kimono, camiseta, faixa ou outro; preço e ativo.
--   produto_tamanhos  — um tamanho por linha (ex.: P, M, G, GG, A1, A2),
--                        com o estoque de cada tamanho.
--   vendas_loja       — uma linha por venda (produto + tamanho + qtd +
--                        valor total + aluno opcional + meio de pagamento).
--
-- A VENDA CAI NO FINANCEIRO:
--   A venda NÃO é registrada pelo cliente em duas tabelas separadas
--   (risco de vender sem lançar, ou lançar sem baixar o estoque). Ela
--   passa pela função SECURITY DEFINER registrar_venda_loja, que faz
--   tudo numa única transação no banco:
--     1. trava a linha do tamanho (SELECT ... FOR UPDATE) e confere o
--        estoque — sem estoque, a venda é recusada;
--     2. insere a linha em vendas_loja;
--     3. insere a transacao correspondente em transacoes:
--        tipo 'receita', categoria 'Loja', status 'pago' (a venda na
--        recepção é sempre à vista, no ato), data_vencimento e
--        data_pagamento = hoje, forma_pagamento informada, id_aluno
--        quando a venda é para um aluno, descricao
--        "Venda loja: <produto> (<tamanho>) x<qtd>", competencia
--        = mês atual (AAAA-MM). É essa linha que o Financeiro, o
--        Dashboard e os Relatórios somam como receita — sem tabela
--        paralela de receita;
--     4. baixa o estoque do tamanho.
--   Se qualquer passo falhar, nada é gravado (rollback).
--
-- VITRINE DO PORTAL:
--   A vitrine (/portal, seção "Loja da academia") é só leitura de
--   produtos ativos e preços, sem compra pelo portal. Ela passa pela
--   função SECURITY DEFINER loja_vitrine, que devolve os produtos
--   ativos com seus tamanhos e estoques — as tabelas da loja NÃO têm
--   policy para anon, então ninguém lê/escreve nelas sem login.
--
-- ESTOQUE MANUAL:
--   Entrada/saída manual de estoque (ex.: chegou reposição, ou peça
--   com defeito) é um UPDATE direto em produto_tamanhos.estoque pela
--   tela /app/loja, permitido só para owner/admin (policy
--   produtos_write). Não há tabela de movimentações nesta fase: o
--   ajuste manual não deixa rastro de quem/quando — se a academia
--   quiser auditoria de estoque, é evolução futura, não desta entrega.
--
-- LIMITAÇÕES CONHECIDAS:
--   a) Sem carrinho e sem venda com vários itens: uma venda = um
--      produto, um tamanho, uma quantidade. Venda de 2 itens diferentes
--      = 2 vendas (2 lançamentos no financeiro).
--   b) Sem devolução/estorno pelo sistema: devolver uma venda exige
--      excluir a linha em vendas_loja, estornar a transacao no
--      Financeiro e devolver o estoque — tudo manual, pela recepção.
--   c) O preço da venda é o preço do produto no momento da venda
--      (valor_unitario copiado para vendas_loja): mudar o preço depois
--      não altera vendas já feitas.
--   d) A categoria 'Loja' em transacoes não está na lista fixa de
--      categorias do formulário manual do Financeiro (que só oferece
--      Mensalidade/Matrícula/Avulso/Outros) — a categoria só aparece
--      nas vendas vindas da loja, e o filtro por categoria do
--      Financeiro não a lista. O valor aparece normalmente nos totais.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Produtos da loja.
--    tipo é texto livre com CHECK nos 4 valores do plano; "outro" cobre
--    qualquer item futuro (boné, garrafa, etc.) sem nova migration.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.produtos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  tipo text NOT NULL DEFAULT 'outro'
    CHECK (tipo IN ('kimono', 'camiseta', 'faixa', 'outro')),
  preco numeric(10, 2) NOT NULL CHECK (preco >= 0),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.produtos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "produtos_select" ON public.produtos;
CREATE POLICY "produtos_select" ON public.produtos
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "produtos_write" ON public.produtos;
CREATE POLICY "produtos_write" ON public.produtos
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

CREATE INDEX IF NOT EXISTS produtos_ativo_idx
  ON public.produtos (ativo, nome);

-- ---------------------------------------------------------------------------
-- 2. Tamanhos e estoque por produto.
--    Um produto pode não ter tamanho (ex.: faixa única): nesse caso a
--    tela cadastra o tamanho "Único". O estoque nunca fica negativo:
--    o CHECK barra UPDATE manual negativo e a função de venda confere
--    antes de baixar.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.produto_tamanhos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_produto uuid NOT NULL REFERENCES public.produtos(id) ON DELETE CASCADE,
  tamanho text NOT NULL,
  estoque integer NOT NULL DEFAULT 0 CHECK (estoque >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id_produto, tamanho)
);

ALTER TABLE public.produto_tamanhos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "produto_tamanhos_select" ON public.produto_tamanhos;
CREATE POLICY "produto_tamanhos_select" ON public.produto_tamanhos
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "produto_tamanhos_write" ON public.produto_tamanhos;
CREATE POLICY "produto_tamanhos_write" ON public.produto_tamanhos
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

CREATE INDEX IF NOT EXISTS produto_tamanhos_produto_idx
  ON public.produto_tamanhos (id_produto);

-- ---------------------------------------------------------------------------
-- 3. Vendas da loja.
--    valor_unitario e valor_total são copiados no momento da venda
--    (ver limitação "c" no cabeçalho). id_aluno é opcional: venda para
--    quem não é aluno (visitante) fica sem vínculo. A transacao do
--    financeiro correspondente é criada pela função registrar_venda_loja
--    e referenciada aqui em id_transacao — venda sem transacao não
--    existe pelo fluxo normal.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendas_loja (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_produto uuid NOT NULL REFERENCES public.produtos(id),
  id_tamanho uuid NOT NULL REFERENCES public.produto_tamanhos(id),
  id_aluno uuid REFERENCES public.alunos(id) ON DELETE SET NULL,
  id_transacao uuid REFERENCES public.transacoes(id) ON DELETE SET NULL,
  quantidade integer NOT NULL CHECK (quantidade > 0),
  valor_unitario numeric(10, 2) NOT NULL CHECK (valor_unitario >= 0),
  valor_total numeric(10, 2) NOT NULL CHECK (valor_total >= 0),
  meio_pagamento public.forma_pagamento NOT NULL DEFAULT 'pix',
  data_venda timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vendas_loja ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "vendas_loja_select" ON public.vendas_loja;
CREATE POLICY "vendas_loja_select" ON public.vendas_loja
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "vendas_loja_write" ON public.vendas_loja;
CREATE POLICY "vendas_loja_write" ON public.vendas_loja
  FOR ALL TO authenticated USING (public.is_admin_or_owner(auth.uid()));

CREATE INDEX IF NOT EXISTS vendas_loja_data_idx
  ON public.vendas_loja (data_venda DESC);
CREATE INDEX IF NOT EXISTS vendas_loja_produto_idx
  ON public.vendas_loja (id_produto);

-- ---------------------------------------------------------------------------
-- 4. registrar_venda_loja — venda + lançamento no financeiro + baixa
--    de estoque, tudo numa única transação (ver cabeçalho).
--    Só owner/admin chamam (a checagem é feita dentro da função, porque
--    SECURITY DEFINER ignora RLS).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_venda_loja(
  p_id_produto uuid,
  p_id_tamanho uuid,
  p_quantidade integer,
  p_meio_pagamento public.forma_pagamento,
  p_id_aluno uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_produto record;
  v_tamanho record;
  v_venda_id uuid;
  v_transacao_id uuid;
  v_total numeric(10, 2);
  v_hoje date := CURRENT_DATE;
BEGIN
  IF NOT public.is_admin_or_owner(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas owner/admin podem registrar vendas da loja.';
  END IF;

  IF p_quantidade IS NULL OR p_quantidade <= 0 THEN
    RAISE EXCEPTION 'Informe uma quantidade maior que zero.';
  END IF;

  SELECT id, nome, preco, ativo INTO v_produto
    FROM public.produtos WHERE id = p_id_produto;

  IF v_produto.id IS NULL THEN
    RAISE EXCEPTION 'Produto não encontrado.';
  END IF;
  IF NOT v_produto.ativo THEN
    RAISE EXCEPTION 'Produto inativo — não pode ser vendido.';
  END IF;

  -- Trava a linha do tamanho: duas vendas simultâneas do último item
  -- não vendem o mesmo estoque duas vezes.
  SELECT id, id_produto, tamanho, estoque INTO v_tamanho
    FROM public.produto_tamanhos WHERE id = p_id_tamanho FOR UPDATE;

  IF v_tamanho.id IS NULL THEN
    RAISE EXCEPTION 'Tamanho não encontrado.';
  END IF;
  IF v_tamanho.id_produto <> p_id_produto THEN
    RAISE EXCEPTION 'O tamanho informado não pertence a este produto.';
  END IF;
  IF v_tamanho.estoque < p_quantidade THEN
    RAISE EXCEPTION 'Estoque insuficiente: há % unidade(s) do tamanho % em estoque.', v_tamanho.estoque, v_tamanho.tamanho;
  END IF;

  IF p_id_aluno IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.alunos WHERE id = p_id_aluno
  ) THEN
    RAISE EXCEPTION 'Aluno não encontrado.';
  END IF;

  v_total := v_produto.preco * p_quantidade;

  -- Lançamento no financeiro: receita paga no ato, categoria 'Loja'.
  INSERT INTO public.transacoes
    (tipo, categoria, descricao, valor, data_vencimento, data_pagamento,
     status, forma_pagamento, competencia, id_aluno)
  VALUES
    ('receita', 'Loja',
     'Venda loja: ' || v_produto.nome || ' (' || v_tamanho.tamanho || ') x' || p_quantidade,
     v_total, v_hoje, v_hoje,
     'pago', p_meio_pagamento,
     to_char(v_hoje, 'YYYY-MM'),
     p_id_aluno)
  RETURNING id INTO v_transacao_id;

  INSERT INTO public.vendas_loja
    (id_produto, id_tamanho, id_aluno, id_transacao,
     quantidade, valor_unitario, valor_total, meio_pagamento)
  VALUES
    (p_id_produto, p_id_tamanho, p_id_aluno, v_transacao_id,
     p_quantidade, v_produto.preco, v_total, p_meio_pagamento)
  RETURNING id INTO v_venda_id;

  UPDATE public.produto_tamanhos
     SET estoque = estoque - p_quantidade
   WHERE id = p_id_tamanho;

  RETURN v_venda_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_venda_loja(uuid, uuid, integer, public.forma_pagamento, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_venda_loja(uuid, uuid, integer, public.forma_pagamento, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. loja_vitrine — produtos ativos com tamanhos e preços, para a
--    vitrine pública do portal do aluno. Só devolve produto ativo, com
--    os tamanhos que têm estoque maior que zero. Não devolve nenhum
--    dado de venda nem de aluno.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_vitrine()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'nome', p.nome,
        'tipo', p.tipo,
        'preco', p.preco,
        'tamanhos', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object('tamanho', t.tamanho, 'estoque', t.estoque)
              ORDER BY t.tamanho
            ),
            '[]'::jsonb
          )
          FROM public.produto_tamanhos t
          WHERE t.id_produto = p.id AND t.estoque > 0
        )
      )
      ORDER BY p.nome
    ),
    '[]'::jsonb
  )
  FROM public.produtos p
  WHERE p.ativo;
$function$;

REVOKE ALL ON FUNCTION public.loja_vitrine() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_vitrine() TO anon, authenticated;
