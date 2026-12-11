/**
 * Loja da academia — Thor BJJ Flow (Fase 4, item 8).
 *
 * Fluxo básico, sem carrinho: um produto, um tamanho, uma quantidade.
 * A venda passa pela função `registrar_venda_loja` (migration
 * 20261211170200), que grava a venda, lança a receita no financeiro
 * (categoria "Loja", status pago, no ato) e baixa o estoque — tudo
 * numa única transação no banco. Se faltar estoque, a venda é recusada
 * antes de gravar qualquer coisa.
 *
 * Estoque manual (entrada/saída) é ajuste direto no tamanho, só para
 * owner/admin. Não há devolução/estorno pelo sistema: devolver uma
 * venda exige estornar a transacao no Financeiro e devolver o estoque
 * manualmente. Sem venda com vários itens: 2 itens diferentes = 2 vendas.
 */

import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, TableSkeletonRows } from "@/components/ui-states";
import { FORMAS_PAGAMENTO, formaLabel, type FormaPagamento } from "@/components/pagamento-dialog";
import { fmtBRL, fmtDate } from "@/lib/format";
import {
  dbLoja, registrarVendaLoja, tipoProdutoLabel, TIPOS_PRODUTO,
  type Produto, type ProdutoTamanho, type TipoProduto, type VendaLoja,
} from "@/lib/loja";
import { Package, Pencil, Plus, ShoppingBag, ShoppingCart, Boxes, Banknote, CalendarDays } from "lucide-react";

export const Route = createFileRoute("/app/loja")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Loja />
    </ProtectedRoute>
  ),
});

interface AlunoLoja {
  id: string;
  nome: string;
}

function Loja() {
  const qc = useQueryClient();
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Produto | null>(null);
  const [vendendo, setVendando] = useState<Produto | null>(null);
  const [estoqueDe, setEstoqueDe] = useState<Produto | null>(null);

  const { data: produtos, isLoading } = useQuery({
    queryKey: ["loja-produtos"],
    queryFn: async () => {
      const { data, error } = await dbLoja.from("produtos").select("*").order("nome");
      if (error) throw error;
      return (data ?? []) as Produto[];
    },
  });

  const { data: tamanhos } = useQuery({
    queryKey: ["loja-tamanhos"],
    queryFn: async () => {
      const { data, error } = await dbLoja.from("produto_tamanhos").select("*").order("tamanho");
      if (error) throw error;
      return (data ?? []) as ProdutoTamanho[];
    },
  });

  const { data: vendas, isLoading: vendasLoading } = useQuery({
    queryKey: ["loja-vendas"],
    queryFn: async () => {
      const { data, error } = await dbLoja
        .from("vendas_loja")
        .select("*,produtos(nome,tipo),produto_tamanhos(tamanho),alunos(nome)")
        .order("data_venda", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as VendaLoja[];
    },
  });

  const { data: alunos } = useQuery({
    queryKey: ["loja-alunos"],
    queryFn: async () => {
      const { data, error } = await dbLoja.from("alunos").select("id,nome").order("nome");
      if (error) throw error;
      return (data ?? []) as AlunoLoja[];
    },
  });

  const tamanhosPorProduto = useMemo(() => {
    const mapa = new Map<string, ProdutoTamanho[]>();
    for (const t of tamanhos ?? []) {
      const lista = mapa.get(t.id_produto) ?? [];
      lista.push(t);
      mapa.set(t.id_produto, lista);
    }
    return mapa;
  }, [tamanhos]);

  const produtosVisiveis = useMemo(
    () => (produtos ?? []).filter((p) => mostrarInativos || p.ativo),
    [produtos, mostrarInativos],
  );

  const hojeISO = new Date().toISOString().slice(0, 10);
  const mesISO = hojeISO.slice(0, 7);
  const stats = useMemo(() => {
    const unidades = (tamanhos ?? []).reduce((s, t) => s + t.estoque, 0);
    const vendasHoje = (vendas ?? []).filter((v) => v.data_venda.slice(0, 10) === hojeISO);
    const receitaMes = (vendas ?? [])
      .filter((v) => v.data_venda.slice(0, 7) === mesISO)
      .reduce((s, v) => s + Number(v.valor_total), 0);
    return {
      ativos: (produtos ?? []).filter((p) => p.ativo).length,
      unidades,
      vendasHoje: vendasHoje.length,
      totalHoje: vendasHoje.reduce((s, v) => s + Number(v.valor_total), 0),
      receitaMes,
    };
  }, [produtos, tamanhos, vendas, hojeISO, mesISO]);

  function invalidar() {
    qc.invalidateQueries({ queryKey: ["loja-produtos"] });
    qc.invalidateQueries({ queryKey: ["loja-tamanhos"] });
    qc.invalidateQueries({ queryKey: ["loja-vendas"] });
    qc.invalidateQueries({ queryKey: ["transacoes"] });
  }

  async function alternarAtivo(p: Produto) {
    const { error } = await dbLoja.from("produtos").update({ ativo: !p.ativo }).eq("id", p.id);
    if (error) return toast.error(error.message);
    toast.success(p.ativo ? `Produto "${p.nome}" desativado — some da vitrine e não pode ser vendido.` : `Produto "${p.nome}" ativado.`);
    invalidar();
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold sm:text-2xl">Loja da academia</h1>
          <p className="text-sm text-muted-foreground">
            Kimono, camiseta e faixa — venda simples com baixa de estoque e lançamento automático no financeiro
          </p>
        </div>
        <Button onClick={() => { setEditando(null); setFormAberto(true); }}>
          <Plus className="mr-2 h-4 w-4" /> Novo produto
        </Button>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Produtos ativos" value={stats.ativos} icon={<ShoppingBag className="h-4 w-4 text-primary" />} />
        <StatCard label="Unidades em estoque" value={stats.unidades} icon={<Boxes className="h-4 w-4 text-primary" />} />
        <StatCard label="Vendas hoje" value={stats.vendasHoje} hint={fmtBRL(stats.totalHoje)} icon={<ShoppingCart className="h-4 w-4 text-primary" />} />
        <StatCard label="Receita da loja no mês" value={fmtBRL(stats.receitaMes)} icon={<Banknote className="h-4 w-4 text-primary" />} />
      </div>

      <div className="flex items-center gap-3">
        <Label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={mostrarInativos}
            onChange={(e) => setMostrarInativos(e.target.checked)}
            className="h-4 w-4 accent-red-600"
          />
          Mostrar produtos inativos
        </Label>
      </div>

      {isLoading && (
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="w-full text-sm"><tbody><TableSkeletonRows rows={4} cols={4} /></tbody></table>
        </div>
      )}

      {!isLoading && produtosVisiveis.length === 0 && (
        <EmptyState
          title="Nenhum produto cadastrado."
          hint="Cadastre o primeiro produto (kimono, camiseta ou faixa) com preço e tamanhos — depois ajuste o estoque de cada tamanho."
        />
      )}

      {!isLoading && produtosVisiveis.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {produtosVisiveis.map((p) => {
            const ts = tamanhosPorProduto.get(p.id) ?? [];
            const total = ts.reduce((s, t) => s + t.estoque, 0);
            return (
              <article key={p.id} className="flex flex-col rounded-lg border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate font-bold">{p.nome}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      <Badge variant="secondary">{tipoProdutoLabel(p.tipo)}</Badge>{" "}
                      {total === 0 ? (
                        <span className="font-medium text-primary">Sem estoque</span>
                      ) : (
                        <span>{total} unidade(s) em estoque</span>
                      )}
                    </p>
                  </div>
                  <p className="shrink-0 text-lg font-bold text-primary">{fmtBRL(p.preco)}</p>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {ts.length === 0 && (
                    <span className="text-xs text-muted-foreground">Sem tamanhos cadastrados — use “Estoque” para adicionar.</span>
                  )}
                  {ts.map((t) => (
                    <span
                      key={t.id}
                      className={[
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        t.estoque === 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
                      ].join(" ")}
                    >
                      {t.tamanho}: {t.estoque}
                    </span>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                  <Button size="sm" disabled={total === 0 || !p.ativo} onClick={() => setVendando(p)}>
                    <ShoppingCart className="mr-1 h-3 w-3" /> Vender
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setEstoqueDe(p)}>
                    <Boxes className="mr-1 h-3 w-3" /> Estoque
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setEditando(p); setFormAberto(true); }}>
                    <Pencil className="mr-1 h-3 w-3" /> Editar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => alternarAtivo(p)}>
                    {p.ativo ? "Desativar" : "Ativar"}
                  </Button>
                </div>
                {!p.ativo && (
                  <p className="mt-2 text-xs text-muted-foreground">Produto inativo: fora da vitrine do portal e sem venda.</p>
                )}
              </article>
            );
          })}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <CalendarDays className="h-4 w-4 text-primary" /> Últimas vendas
          <span className="text-xs font-normal text-muted-foreground">(cada venda já entrou no financeiro como receita “Loja”, paga no ato)</span>
        </h2>
        {vendasLoading ? (
          <div className="overflow-hidden rounded-lg border bg-card">
            <table className="w-full text-sm"><tbody><TableSkeletonRows rows={4} cols={5} /></tbody></table>
          </div>
        ) : (vendas ?? []).length === 0 ? (
          <EmptyState title="Nenhuma venda registrada." hint="As vendas feitas aqui aparecem nesta lista e no Financeiro." />
        ) : (
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3">Produto</th>
                    <th className="px-4 py-3">Tamanho</th>
                    <th className="px-4 py-3">Qtd.</th>
                    <th className="px-4 py-3">Aluno</th>
                    <th className="px-4 py-3">Pagamento</th>
                    <th className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(vendas ?? []).map((v) => (
                    <tr key={v.id} className="border-t border-border hover:bg-muted/30">
                      <td className="px-4 py-3 whitespace-nowrap">{fmtDate(v.data_venda)}</td>
                      <td className="px-4 py-3 font-medium">{v.produtos?.nome ?? "—"}</td>
                      <td className="px-4 py-3">{v.produto_tamanhos?.tamanho ?? "—"}</td>
                      <td className="px-4 py-3">{v.quantidade}</td>
                      <td className="px-4 py-3 text-muted-foreground">{v.alunos?.nome ?? "Visitante"}</td>
                      <td className="px-4 py-3">{formaLabel(v.meio_pagamento)}</td>
                      <td className="px-4 py-3 text-right font-medium">{fmtBRL(v.valor_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">
              <Package className="mr-1 inline h-3 w-3" />
              Mostrando até 100 vendas mais recentes. O histórico completo fica no Financeiro (categoria “Loja”).
            </p>
          </div>
        )}
      </section>

      <ProdutoFormDialog
        open={formAberto}
        onOpenChange={setFormAberto}
        produto={editando}
        onSaved={invalidar}
      />
      <VendaDialog
        produto={vendendo}
        tamanhos={vendendo ? (tamanhosPorProduto.get(vendendo.id) ?? []) : []}
        alunos={alunos ?? []}
        onOpenChange={(v) => { if (!v) setVendando(null); }}
        onSaved={() => { invalidar(); setVendando(null); }}
      />
      <EstoqueDialog
        produto={estoqueDe}
        tamanhos={estoqueDe ? (tamanhosPorProduto.get(estoqueDe.id) ?? []) : []}
        onOpenChange={(v) => { if (!v) setEstoqueDe(null); }}
        onSaved={invalidar}
      />
    </div>
  );
}

function StatCard({ label, value, hint, icon }: { label: string; value: number | string; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted-foreground">{icon}{label}</p>
      <p className="mt-1 truncate text-2xl font-bold">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Formulário de produto                                               */
/* ------------------------------------------------------------------ */

function ProdutoFormDialog({
  open, onOpenChange, produto, onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  produto: Produto | null;
  onSaved: () => void;
}) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<TipoProduto>("kimono");
  const [preco, setPreco] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [busy, setBusy] = useState(false);

  // Pré-preenche ao abrir (edição) ou limpa (novo produto).
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = open ? (produto?.id ?? "novo") : null;
  if (key !== lastKey) {
    setLastKey(key);
    setNome(produto?.nome ?? "");
    setTipo((produto?.tipo as TipoProduto) ?? "kimono");
    setPreco(produto ? String(produto.preco) : "");
    setAtivo(produto?.ativo ?? true);
  }

  async function salvar() {
    if (nome.trim().length < 2) return toast.error("Informe o nome do produto");
    const valor = Number(preco.replace(",", "."));
    if (!preco || Number.isNaN(valor) || valor < 0) return toast.error("Informe um preço válido (0 ou maior)");
    setBusy(true);
    const payload = { nome: nome.trim(), tipo, preco: valor, ativo };
    const { error } = produto
      ? await dbLoja.from("produtos").update(payload).eq("id", produto.id)
      : await dbLoja.from("produtos").insert(payload);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(produto ? "Produto atualizado" : "Produto criado — agora cadastre os tamanhos e o estoque no botão “Estoque”.");
    onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{produto ? "Editar produto" : "Novo produto"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="loja-nome">Nome *</Label>
            <Input id="loja-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Kimono Thor BJJ" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tipo *</Label>
              <Select value={tipo} onValueChange={(v) => setTipo(v as TipoProduto)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TIPOS_PRODUTO.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loja-preco">Preço (R$) *</Label>
              <Input id="loja-preco" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value.replace(/[^0-9.,]/g, ""))} placeholder="0,00" />
            </div>
          </div>
          <Label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="h-4 w-4 accent-red-600" />
            Produto ativo (aparece na vitrine do portal e pode ser vendido)
          </Label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={salvar} disabled={busy}>{busy ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Venda simples                                                       */
/* ------------------------------------------------------------------ */

function VendaDialog({
  produto, tamanhos, alunos, onOpenChange, onSaved,
}: {
  produto: Produto | null;
  tamanhos: ProdutoTamanho[];
  alunos: AlunoLoja[];
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [tamanhoId, setTamanhoId] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [alunoId, setAlunoId] = useState("sem-aluno");
  const [forma, setForma] = useState<FormaPagamento>("pix");
  const [busy, setBusy] = useState(false);

  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = produto?.id ?? null;
  if (key !== lastKey) {
    setLastKey(key);
    setTamanhoId("");
    setQuantidade("1");
    setAlunoId("sem-aluno");
    setForma("pix");
  }

  const tamanho = tamanhos.find((t) => t.id === tamanhoId) ?? null;
  const qtd = Math.max(1, Number(quantidade) || 1);
  const total = produto ? Number(produto.preco) * qtd : 0;

  async function confirmar() {
    if (!produto) return;
    if (!tamanho) return toast.error("Escolha o tamanho");
    if (qtd > tamanho.estoque) return toast.error(`Só há ${tamanho.estoque} unidade(s) do tamanho ${tamanho.tamanho} em estoque.`);
    setBusy(true);
    try {
      await registrarVendaLoja({
        id_produto: produto.id,
        id_tamanho: tamanho.id,
        quantidade: qtd,
        meio_pagamento: forma,
        id_aluno: alunoId === "sem-aluno" ? null : alunoId,
      });
      toast.success(`Venda registrada: ${produto.nome} (${tamanho.tamanho}) x${qtd} — ${fmtBRL(total)}. Já entrou no financeiro como receita “Loja”.`);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!produto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Vender — {produto?.nome ?? ""}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Preço unitário: <strong className="text-foreground">{produto ? fmtBRL(produto.preco) : "—"}</strong>
            {" · "}A venda entra no financeiro como receita “Loja”, paga no ato, e baixa o estoque.
          </p>
          <div className="space-y-1.5">
            <Label>Tamanho *</Label>
            <Select value={tamanhoId} onValueChange={setTamanhoId}>
              <SelectTrigger><SelectValue placeholder="Escolha o tamanho" /></SelectTrigger>
              <SelectContent>
                {tamanhos.map((t) => (
                  <SelectItem key={t.id} value={t.id} disabled={t.estoque === 0}>
                    {t.tamanho} — {t.estoque === 0 ? "esgotado" : `${t.estoque} em estoque`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="loja-qtd">Quantidade *</Label>
              <Input
                id="loja-qtd" type="number" min={1} max={tamanho?.estoque ?? 1}
                value={quantidade}
                onChange={(e) => setQuantidade(e.target.value.replace(/\D/g, ""))}
              />
              {tamanho && <p className="text-xs text-muted-foreground">Máximo: {tamanho.estoque}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Pagamento *</Label>
              <Select value={forma} onValueChange={(v) => setForma(v as FormaPagamento)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {FORMAS_PAGAMENTO.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Aluno (opcional)</Label>
            <Select value={alunoId} onValueChange={setAlunoId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="sem-aluno">Visitante (sem aluno)</SelectItem>
                {alunos.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="rounded-md border bg-muted/30 p-3 text-sm">
            Total: <strong className="text-lg">{fmtBRL(total)}</strong>
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={confirmar} disabled={busy || !tamanho}>{busy ? "Registrando…" : "Confirmar venda"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Controle de estoque (entrada/saída manual + novo tamanho)           */
/* ------------------------------------------------------------------ */

function EstoqueDialog({
  produto, tamanhos, onOpenChange, onSaved,
}: {
  produto: Produto | null;
  tamanhos: ProdutoTamanho[];
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [estoques, setEstoques] = useState<Record<string, string>>({});
  const [novoTamanho, setNovoTamanho] = useState("");
  const [novoEstoque, setNovoEstoque] = useState("");
  const [busy, setBusy] = useState(false);

  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = produto?.id ?? null;
  if (key !== lastKey) {
    setLastKey(key);
    setEstoques(Object.fromEntries((tamanhos ?? []).map((t) => [t.id, String(t.estoque)])));
    setNovoTamanho("");
    setNovoEstoque("");
  }

  async function salvarEstoques() {
    if (!produto) return;
    setBusy(true);
    for (const t of tamanhos) {
      const novo = Number(estoques[t.id] ?? t.estoque);
      if (!Number.isNaN(novo) && novo >= 0 && novo !== t.estoque) {
        const { error } = await dbLoja.from("produto_tamanhos").update({ estoque: novo }).eq("id", t.id);
        if (error) {
          setBusy(false);
          return toast.error(error.message);
        }
      }
    }
    setBusy(false);
    toast.success("Estoque atualizado");
    onSaved();
  }

  async function adicionarTamanho() {
    if (!produto) return;
    const tam = novoTamanho.trim();
    if (!tam) return toast.error("Informe o tamanho (ex.: M, G, A2 ou Único)");
    const est = Number(novoEstoque || "0");
    if (Number.isNaN(est) || est < 0) return toast.error("Informe um estoque inicial válido (0 ou maior)");
    setBusy(true);
    const { error } = await dbLoja.from("produto_tamanhos").insert({ id_produto: produto.id, tamanho: tam, estoque: est });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`Tamanho ${tam} adicionado com ${est} unidade(s)`);
    setNovoTamanho("");
    setNovoEstoque("");
    onSaved();
  }

  return (
    <Dialog open={!!produto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Estoque — {produto?.nome ?? ""}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Ajuste manual de entrada/saída: aumente quando chegar reposição, diminua para
            acerto (peça com defeito, por exemplo). A venda pela tela já baixa o estoque sozinha.
          </p>
          {tamanhos.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhum tamanho cadastrado ainda — adicione o primeiro abaixo.</p>
          )}
          {tamanhos.map((t) => (
            <div key={t.id} className="flex items-center gap-3">
              <Label className="w-16 shrink-0 font-medium">{t.tamanho}</Label>
              <Input
                type="number" min={0}
                value={estoques[t.id] ?? String(t.estoque)}
                onChange={(e) => setEstoques((prev) => ({ ...prev, [t.id]: e.target.value.replace(/\D/g, "") }))}
                aria-label={`Estoque do tamanho ${t.tamanho}`}
              />
              <span className="w-16 shrink-0 text-xs text-muted-foreground">unidade(s)</span>
            </div>
          ))}
          <div className="rounded-md border bg-muted/30 p-3">
            <p className="text-sm font-medium">Adicionar tamanho</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Input className="min-w-24 flex-1" placeholder="Tamanho (M, A2, Único…)" value={novoTamanho} onChange={(e) => setNovoTamanho(e.target.value)} />
              <Input className="w-24" type="number" min={0} placeholder="Estoque" value={novoEstoque} onChange={(e) => setNovoEstoque(e.target.value.replace(/\D/g, ""))} />
              <Button variant="outline" size="sm" onClick={adicionarTamanho} disabled={busy}>
                <Plus className="mr-1 h-3 w-3" /> Adicionar
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button onClick={salvarEstoques} disabled={busy}>{busy ? "Salvando…" : "Salvar estoque"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
