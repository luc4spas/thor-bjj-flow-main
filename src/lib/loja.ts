/**
 * Loja da academia — Thor BJJ Flow (Fase 4, item 8).
 *
 * Fluxo básico, sem carrinho: um produto, um tamanho, uma quantidade.
 * A venda passa pela função SECURITY DEFINER `registrar_venda_loja`
 * (migration 20261211170200), que numa única transação grava a venda,
 * lança a receita no financeiro (categoria "Loja", status pago) e
 * baixa o estoque. A aplicação nunca escreve em vendas_loja ou
 * transacoes diretamente para vender — só via essa função.
 *
 * As tabelas novas ainda não estão no types.ts gerado — o acesso passa
 * pelo cliente tipado `dbLoja` abaixo, que estende os tipos gerados sem
 * tocar em types.ts (mesmo padrão de `dbFase4` em src/lib/turmas.ts).
 * Quando o types.ts for regenerado com as tabelas novas, este bloco
 * pode ser removido e as chamadas passam a usar o `supabase` direto.
 */

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FormaPagamento } from "@/components/pagamento-dialog";

export type TipoProduto = "kimono" | "camiseta" | "faixa" | "outro";

export const TIPOS_PRODUTO: { value: TipoProduto; label: string }[] = [
  { value: "kimono", label: "Kimono" },
  { value: "camiseta", label: "Camiseta" },
  { value: "faixa", label: "Faixa" },
  { value: "outro", label: "Outro" },
];

export function tipoProdutoLabel(t: string | null | undefined): string {
  return TIPOS_PRODUTO.find((x) => x.value === t)?.label ?? t ?? "—";
}

/** Sugestões de tamanho ao cadastrar (o campo aceita qualquer texto). */
export const TAMANHOS_SUGERIDOS = ["P", "M", "G", "GG", "A0", "A1", "A2", "A3", "A4", "Único"];

export interface Produto {
  id: string;
  nome: string;
  tipo: TipoProduto;
  preco: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export type ProdutoInsert = Omit<Produto, "id" | "created_at" | "updated_at">;
export type ProdutoUpdate = Partial<ProdutoInsert>;

export interface ProdutoTamanho {
  id: string;
  id_produto: string;
  tamanho: string;
  estoque: number;
  created_at: string;
}

export type ProdutoTamanhoInsert = Omit<ProdutoTamanho, "id" | "created_at">;

export interface VendaLoja {
  id: string;
  id_produto: string;
  id_tamanho: string;
  id_aluno: string | null;
  id_transacao: string | null;
  quantidade: number;
  valor_unitario: number;
  valor_total: number;
  meio_pagamento: FormaPagamento;
  data_venda: string;
  created_at: string;
  produtos?: { nome: string; tipo: string } | null;
  produto_tamanhos?: { tamanho: string } | null;
  alunos?: { nome: string } | null;
}

export type DbLoja = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      produtos: {
        Row: Produto;
        Insert: ProdutoInsert;
        Update: ProdutoUpdate;
        Relationships: [];
      };
      produto_tamanhos: {
        Row: ProdutoTamanho;
        Insert: ProdutoTamanhoInsert;
        Update: Partial<ProdutoTamanhoInsert>;
        Relationships: [];
      };
      vendas_loja: {
        Row: VendaLoja;
        Insert: Omit<VendaLoja, "id" | "created_at" | "produtos" | "produto_tamanhos" | "alunos">;
        Update: Partial<Omit<VendaLoja, "id" | "created_at">>;
        Relationships: [];
      };
    };
  };
};

/** Cliente Supabase com as tabelas da loja tipadas. */
export const dbLoja = supabase as unknown as SupabaseClient<DbLoja>;

/**
 * Registra uma venda: venda + receita no financeiro + baixa de estoque,
 * tudo numa única transação no banco (função registrar_venda_loja).
 * Lança erro com a mensagem do banco quando não há estoque.
 */
export async function registrarVendaLoja(args: {
  id_produto: string;
  id_tamanho: string;
  quantidade: number;
  meio_pagamento: FormaPagamento;
  id_aluno: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc("registrar_venda_loja", {
    p_id_produto: args.id_produto,
    p_id_tamanho: args.id_tamanho,
    p_quantidade: args.quantidade,
    p_meio_pagamento: args.meio_pagamento,
    p_id_aluno: args.id_aluno,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

/* ------------------------------------------------------------------ */
/* Vitrine pública (portal do aluno)                                   */
/* ------------------------------------------------------------------ */

export interface VitrineTamanho {
  tamanho: string;
  estoque: number;
}

export interface VitrineProduto {
  id: string;
  nome: string;
  tipo: string;
  preco: number;
  tamanhos: VitrineTamanho[];
}

/**
 * Produtos ativos com preços e tamanhos em estoque, para a vitrine do
 * portal. Função SECURITY DEFINER (loja_vitrine): não exige login e não
 * expõe vendas nem dados de alunos. Só vitrine — sem compra pelo portal.
 */
export async function lojaVitrine(): Promise<VitrineProduto[]> {
  const { data, error } = await supabase.rpc("loja_vitrine");
  if (error) throw new Error(error.message);
  return (data ?? []) as VitrineProduto[];
}
