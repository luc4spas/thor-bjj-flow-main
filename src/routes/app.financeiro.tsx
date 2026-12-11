import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fmtBRL, fmtCompetencia, fmtDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Check, Plus, Pencil, Trash2, MoreHorizontal, RotateCcw, Download, ArrowUp, ArrowDown, ChevronsUpDown, RefreshCw } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { PagamentoDialog, FORMAS_PAGAMENTO, formaLabel, type FormaPagamento } from "@/components/pagamento-dialog";
import { exportarXLSX } from "@/lib/exportar";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PaginationBar, usePagination } from "@/components/pagination-bar";
import { TableSkeletonRows, EmptyState } from "@/components/ui-states";
import { Search, X } from "lucide-react";

export const Route = createFileRoute("/app/financeiro")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Financeiro />
    </ProtectedRoute>
  ),
});

type TipoTrans = "receita" | "despesa";

interface TransacaoRow {
  id: string;
  tipo: TipoTrans;
  categoria: string;
  descricao: string | null;
  valor: number;
  data_vencimento: string;
  data_pagamento: string | null;
  status: "pendente" | "pago" | "cancelado";
  forma_pagamento: FormaPagamento | null;
  competencia: string | null;
  id_aluno: string | null;
  alunos: { nome: string } | null;
}

function Financeiro() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<TipoTrans>("receita");
  const [openForm, setOpenForm] = useState(false);
  const [editing, setEditing] = useState<TransacaoRow | null>(null);
  const [deleting, setDeleting] = useState<TransacaoRow | null>(null);
  const [paying, setPaying] = useState<TransacaoRow | null>(null);

  // filtros
  const [busca, setBusca] = useState("");
  const [statusF, setStatusF] = useState<"todos" | "pendente" | "pago" | "atrasado">("todos");
  const [formaF, setFormaF] = useState<"todas" | FormaPagamento>("todas");
  const [categoriaF, setCategoriaF] = useState<string>("todas");
  const [dtIni, setDtIni] = useState("");
  const [dtFim, setDtFim] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Ordenação clicável nas colunas (Fase 2). Padrão: vencimento, com a
  // regra da Fase 1 (pendentes — vencidos e vencendo — primeiro).
  const [sortKey, setSortKey] = useState<"vencimento" | "valor" | "aluno">("vencimento");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  // Períodos prontos (Fase 2): definem o filtro de datas/status de uma vez.
  const [periodo, setPeriodo] = useState<"todos" | "mes" | "vencidos" | "7dias" | null>("todos");
  // Baixa em lote (Fase 2): ids selecionados na lista.
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [baixaLote, setBaixaLote] = useState(false);
  // Cobrança recorrente: geração manual das mensalidades do mês.
  const [gerando, setGerando] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["transacoes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transacoes")
        .select("id,tipo,categoria,descricao,valor,data_vencimento,data_pagamento,status,forma_pagamento,competencia,id_aluno,alunos(nome)")
        .order("data_vencimento", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as TransacaoRow[];
    },
  });

  // Gera as mensalidades do próximo ciclo para os contratos contínuos cujo
  // vencimento está a até 7 dias. É o reforço manual da rotina diária
  // (pg_cron) — a função no banco é idempotente: rodar duas vezes não
  // duplica nenhuma parcela. Ver relatorio-cobranca-recorrente.md.
  async function gerarMensalidades() {
    setGerando(true);
    try {
      const { data: res, error } = await supabase.rpc("gerar_mensalidades_proximo_ciclo");
      if (error) throw error;
      const row = Array.isArray(res) ? res[0] : null;
      const geradas = row?.parcelas_geradas ?? 0;
      const processados = row?.contratos_processados ?? 0;
      if (geradas > 0) {
        toast.success(`${geradas} mensalidade(s) gerada(s) — ${processados} contrato(s) contínuo(s) verificado(s)`);
      } else {
        toast.info(`Nenhuma mensalidade nova — ${processados} contrato(s) contínuo(s) verificado(s), todos em dia com a cobrança`);
      }
      invalidate();
    } catch (e) {
      toast.error("Falha ao gerar mensalidades: " + (e as Error).message);
    } finally {
      setGerando(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  const filtered = (data ?? []).filter((t) => {
    if (t.tipo !== tab) return false;
    if (busca) {
      const q = busca.toLowerCase();
      const hay = `${t.descricao ?? ""} ${t.categoria} ${t.alunos?.nome ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (statusF !== "todos") {
      const atrasado = t.status === "pendente" && t.data_vencimento < today;
      if (statusF === "atrasado" && !atrasado) return false;
      if (statusF === "pendente" && (t.status !== "pendente" || atrasado)) return false;
      if (statusF === "pago" && t.status !== "pago") return false;
    }
    if (formaF !== "todas" && t.forma_pagamento !== formaF) return false;
    if (categoriaF !== "todas" && t.categoria !== categoriaF) return false;
    if (dtIni && t.data_vencimento < dtIni) return false;
    if (dtFim && t.data_vencimento > dtFim) return false;
    return true;
  });

  // Ordenação (Fase 1 + Fase 2): padrão é "vencimento" — primeiro o que
  // exige ação (pendentes, vencidos e vencendo, pelo vencimento mais
  // próximo), depois os pagos (mais recentes). Clicar no cabeçalho de
  // Vencimento, Aluno ou Valor muda a ordenação.
  const ordenado = [...filtered].sort((a, b) => {
    const dir = sortDir === "asc" ? 1 : -1;
    if (sortKey === "valor") return (Number(a.valor) - Number(b.valor)) * dir;
    if (sortKey === "aluno") {
      const na = (a.alunos?.nome ?? a.categoria).toLowerCase();
      const nb = (b.alunos?.nome ?? b.categoria).toLowerCase();
      return na.localeCompare(nb) * dir;
    }
    if (sortDir === "desc") return b.data_vencimento.localeCompare(a.data_vencimento);
    const pa = a.status === "pendente" ? 0 : 1;
    const pb = b.status === "pendente" ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return pa === 0
      ? a.data_vencimento.localeCompare(b.data_vencimento)
      : b.data_vencimento.localeCompare(a.data_vencimento);
  });

  function trocarOrdem(key: typeof sortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir("asc"); }
    setPage(1);
  }

  function aplicarPeriodo(p: "todos" | "mes" | "vencidos" | "7dias") {
    setPeriodo(p);
    setPage(1);
    const hoje = new Date();
    if (p === "todos") { setDtIni(""); setDtFim(""); setStatusF("todos"); }
    else if (p === "mes") {
      setDtIni(new Date(hoje.getFullYear(), hoje.getMonth(), 1).toISOString().slice(0, 10));
      setDtFim(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).toISOString().slice(0, 10));
      setStatusF("todos");
    } else if (p === "vencidos") { setDtIni(""); setDtFim(""); setStatusF("atrasado"); }
    else if (p === "7dias") {
      setDtIni(hoje.toISOString().slice(0, 10));
      setDtFim(new Date(hoje.getTime() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10));
      setStatusF("todos");
    }
  }

  async function exportar() {
    if (ordenado.length === 0) return toast.info("Nada para exportar com os filtros atuais.");
    try {
      const rows = ordenado.map((t) => ({
        Vencimento: fmtDate(t.data_vencimento),
        Competência: fmtCompetencia(t.competencia ?? t.data_vencimento.slice(0, 7)),
        [tab === "receita" ? "Aluno" : "Categoria"]: tab === "receita" ? (t.alunos?.nome ?? "—") : t.categoria,
        Descrição: t.descricao ?? "",
        Valor: Number(t.valor),
        Status: t.status === "pago" ? "Pago" : (t.status === "pendente" && t.data_vencimento < today ? "Atrasado" : "Pendente"),
        Pagamento: fmtDate(t.data_pagamento),
        Forma: formaLabel(t.forma_pagamento),
      }));
      const nome = await exportarXLSX(rows, `financeiro_${tab}`, "Financeiro");
      toast.success(`Exportado: ${nome} (${rows.length} lançamentos)`);
    } catch (e) {
      toast.error("Falha ao exportar: " + (e as Error).message);
    }
  }

  const pendentesSelecionados = ordenado.filter((t) => selecionados.has(t.id) && t.status === "pendente");

  async function confirmarBaixaLote(forma: FormaPagamento, dataPagto: string) {
    const ids = pendentesSelecionados.map((t) => t.id);
    if (ids.length === 0) return;
    const { error } = await supabase.from("transacoes").update({
      status: "pago", data_pagamento: dataPagto, forma_pagamento: forma,
    }).in("id", ids);
    if (error) toast.error(error.message);
    else {
      toast.success(`${ids.length} lançamento(s) baixado(s)`);
      setSelecionados(new Set());
      setBaixaLote(false);
      invalidate();
    }
  }

  const totais = filtered.reduce(
    (acc, t) => {
      acc.total += Number(t.valor);
      if (t.status === "pago") acc.pago += Number(t.valor);
      else acc.aberto += Number(t.valor);
      return acc;
    },
    { total: 0, pago: 0, aberto: 0 },
  );

  const pag = usePagination(ordenado, page, pageSize);
  const list = pag.pageItems;

  const categoriasDisponiveis = Array.from(
    new Set((data ?? []).filter((t) => t.tipo === tab).map((t) => t.categoria)),
  ).sort();

  function limparFiltros() {
    setBusca(""); setStatusF("todos"); setFormaF("todas");
    setCategoriaF("todas"); setDtIni(""); setDtFim(""); setPage(1);
    setPeriodo("todos"); setSelecionados(new Set());
  }

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["transacoes"] });
    qc.invalidateQueries({ queryKey: ["dashboard-financeiro"] });
    qc.invalidateQueries({ queryKey: ["alunos-list"] });
  }

  async function reabrir(id: string) {
    const { error } = await supabase.from("transacoes").update({
      status: "pendente", data_pagamento: null, forma_pagamento: null,
    }).eq("id", id);
    if (error) toast.error(error.message);
    else { toast.success("Lançamento reaberto"); invalidate(); }
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from("transacoes").delete().eq("id", deleting.id);
    if (error) toast.error(error.message);
    else { toast.success("Lançamento excluído"); invalidate(); }
    setDeleting(null);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">Financeiro</h1>
          <p className="text-sm text-muted-foreground">Contas a Receber e a Pagar</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={gerarMensalidades} disabled={isLoading || gerando} title="Gerar agora as mensalidades do próximo ciclo dos contratos contínuos (renovação automática) com vencimento nos próximos 7 dias. A rotina diária automática faz o mesmo; este botão é o reforço manual.">
            <RefreshCw className="mr-2 h-4 w-4" /> {gerando ? "Gerando…" : "Gerar mensalidades do mês"}
          </Button>
          <Button variant="outline" onClick={exportar} disabled={isLoading} title="Exportar os lançamentos filtrados em planilha Excel">
            <Download className="mr-2 h-4 w-4" /> Exportar
          </Button>
          <Button onClick={() => { setEditing(null); setOpenForm(true); }}>
            <Plus className="mr-2 h-4 w-4" /> Novo Lançamento
          </Button>
        </div>
      </header>

      <Tabs value={tab} onValueChange={(v) => { setTab(v as TipoTrans); setPage(1); setCategoriaF("todas"); setSelecionados(new Set()); }}>
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="receita">Contas a Receber</TabsTrigger>
          <TabsTrigger value="despesa">Contas a Pagar</TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-4 space-y-4">
          {/* Filtros */}
          <div className="rounded-lg border bg-card p-3">
            {/* Períodos prontos (Fase 2) */}
            <div className="mb-3 flex flex-wrap gap-2">
              <span className="self-center text-xs font-medium text-muted-foreground">Período:</span>
              {(["todos", "mes", "vencidos", "7dias"] as const).map((v) => (
                <Button
                  key={v}
                  size="sm"
                  variant={periodo === v ? "default" : "outline"}
                  onClick={() => aplicarPeriodo(v)}
                >
                  {v === "todos" ? "Todos" : v === "mes" ? "Este mês" : v === "vencidos" ? "Vencidos" : "Próximos 7 dias"}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2 relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-9" placeholder="Buscar descrição, aluno…"
                  value={busca} onChange={(e) => { setBusca(e.target.value); setPage(1); }} />
              </div>
              <Select value={statusF} onValueChange={(v) => { setStatusF(v as typeof statusF); setPage(1); setPeriodo(null); }}>
                <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos status</SelectItem>
                  <SelectItem value="pendente">Pendente</SelectItem>
                  <SelectItem value="atrasado">Atrasado</SelectItem>
                  <SelectItem value="pago">Pago</SelectItem>
                </SelectContent>
              </Select>
              <Select value={categoriaF} onValueChange={(v) => { setCategoriaF(v); setPage(1); }}>
                <SelectTrigger><SelectValue placeholder="Categoria" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas categorias</SelectItem>
                  {categoriasDisponiveis.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={formaF} onValueChange={(v) => { setFormaF(v as typeof formaF); setPage(1); }}>
                <SelectTrigger><SelectValue placeholder="Forma de pagamento" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas formas</SelectItem>
                  {FORMAS_PAGAMENTO.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <div className="flex items-end gap-1">
                <Button variant="ghost" size="sm" onClick={limparFiltros} className="ml-auto">
                  <X className="mr-1 h-3 w-3" /> Limpar
                </Button>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">Vencimento de</Label>
                <Input type="date" value={dtIni} onChange={(e) => { setDtIni(e.target.value); setPage(1); setPeriodo(null); }} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Vencimento até</Label>
                <Input type="date" value={dtFim} onChange={(e) => { setDtFim(e.target.value); setPage(1); setPeriodo(null); }} />
              </div>
              <div className="md:col-span-2 grid grid-cols-3 gap-2 self-end rounded-md border bg-muted/30 px-3 py-2 text-xs">
                <div><div className="text-muted-foreground">Total</div><div className="font-semibold">{isLoading ? "—" : fmtBRL(totais.total)}</div></div>
                <div><div className="text-muted-foreground">Pago</div><div className="font-semibold text-success">{isLoading ? "—" : fmtBRL(totais.pago)}</div></div>
                <div><div className="text-muted-foreground">Em aberto</div><div className="font-semibold text-warning">{isLoading ? "—" : fmtBRL(totais.aberto)}</div></div>
              </div>
            </div>
          </div>

          {/* Barra de seleção — baixa em lote (Fase 2) */}
          {selecionados.size > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 text-sm">
              <span>
                <strong>{selecionados.size}</strong> selecionado(s) · {pendentesSelecionados.length} pendente(s)
              </span>
              <Button size="sm" disabled={pendentesSelecionados.length === 0} onClick={() => setBaixaLote(true)} title="Dar baixa em todos os lançamentos pendentes selecionados">
                <Check className="mr-1 h-3 w-3" /> Dar baixa em {pendentesSelecionados.length}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelecionados(new Set())}>Limpar seleção</Button>
            </div>
          )}

          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <Checkbox
                      aria-label="Selecionar todos da página"
                      checked={list.length > 0 && list.every((t) => selecionados.has(t.id))}
                      onCheckedChange={(v) => {
                        setSelecionados((prev) => {
                          const next = new Set(prev);
                          if (v) list.forEach((t) => next.add(t.id));
                          else list.forEach((t) => next.delete(t.id));
                          return next;
                        });
                      }}
                    />
                  </th>
                  <ThOrdenavel label="Vencimento" k="vencimento" sortKey={sortKey} sortDir={sortDir} onSort={trocarOrdem} />
                  <th className="px-4 py-3">Competência</th>
                  <ThOrdenavel label={tab === "receita" ? "Aluno" : "Categoria"} k="aluno" sortKey={sortKey} sortDir={sortDir} onSort={trocarOrdem} />
                  <th className="px-4 py-3">Descrição</th>
                  <ThOrdenavel label="Valor" k="valor" sortKey={sortKey} sortDir={sortDir} onSort={trocarOrdem} />
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Pagamento</th>
                  <th className="px-4 py-3">Forma</th>
                  <th className="px-4 py-3 w-32"></th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <TableSkeletonRows rows={8} cols={10} />}
                {!isLoading && list.length === 0 && (
                  <tr><td colSpan={10}>
                    <EmptyState
                      title={tab === "despesa" ? "Nenhuma conta a pagar." : "Sem registros."}
                      hint={tab === "despesa"
                        ? "Contas a pagar são as despesas da academia (aluguel, salários, material). Cadastre a primeira com o botão “Novo Lançamento”."
                        : "Nenhum lançamento para os filtros atuais. Ajuste os filtros ou cadastre um lançamento."}
                      action={(
                        <Button size="sm" onClick={() => { setEditing(null); setOpenForm(true); }}>
                          <Plus className="mr-2 h-4 w-4" /> Novo Lançamento
                        </Button>
                      )}
                    />
                  </td></tr>
                )}
                {list.map((t) => {
                  const atrasado = t.status === "pendente" && t.data_vencimento < today;
                  return (
                    <tr key={t.id} className={["border-t border-border hover:bg-muted/20", atrasado ? "bg-[var(--danger-row)]" : ""].join(" ")}>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Selecionar lançamento de ${t.alunos?.nome ?? t.categoria} — ${fmtBRL(t.valor)}`}
                          checked={selecionados.has(t.id)}
                          onCheckedChange={(v) => {
                            setSelecionados((prev) => {
                              const next = new Set(prev);
                              if (v) next.add(t.id); else next.delete(t.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="px-4 py-3">{fmtDate(t.data_vencimento)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{fmtCompetencia(t.competencia ?? t.data_vencimento.slice(0, 7))}</td>
                      <td className="px-4 py-3">{tab === "receita" ? (t.alunos?.nome ?? "—") : t.categoria}</td>
                      <td className="px-4 py-3 text-muted-foreground">{t.descricao ?? "—"}</td>
                      <td className="px-4 py-3 font-medium">{fmtBRL(t.valor)}</td>
                      <td className="px-4 py-3">
                        <span className={[
                          "rounded-full px-2 py-0.5 text-xs",
                          t.status === "pago" ? "bg-success/15 text-success" : atrasado ? "bg-primary/20 text-primary" : "bg-warning/15 text-warning",
                        ].join(" ")}>
                          {t.status === "pago" ? "Pago" : atrasado ? "Atrasado" : "Pendente"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{fmtDate(t.data_pagamento)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formaLabel(t.forma_pagamento)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {t.status === "pendente" && (
                            <Button size="sm" variant="outline" onClick={() => setPaying(t)}>
                              <Check className="mr-1 h-3 w-3" /> Pagar
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8" title="Mais ações" aria-label={`Mais ações do lançamento de ${t.alunos?.nome ?? t.categoria}`}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => { setEditing(t); setOpenForm(true); }}>
                                <Pencil className="mr-2 h-4 w-4" /> Editar
                              </DropdownMenuItem>
                              {t.status === "pago" && (
                                <DropdownMenuItem onClick={() => reabrir(t.id)}>
                                  <RotateCcw className="mr-2 h-4 w-4" /> Reabrir
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem className="text-destructive" onClick={() => setDeleting(t)}>
                                <Trash2 className="mr-2 h-4 w-4" /> Excluir
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
            <PaginationBar
              page={pag.page} totalPages={pag.totalPages} total={pag.total}
              from={pag.from} to={pag.to} pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
            />
          </div>
        </TabsContent>
      </Tabs>

      <TransacaoDialog
        open={openForm}
        onOpenChange={(v) => { setOpenForm(v); if (!v) setEditing(null); }}
        defaultTipo={tab}
        editing={editing}
        onSaved={invalidate}
      />
      <PagamentoDialog
        transacao={paying}
        onOpenChange={(v) => { if (!v) setPaying(null); }}
        onSaved={invalidate}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(v) => { if (!v) setDeleting(null); }}
        title="Excluir lançamento"
        description={deleting ? `Excluir o lançamento "${deleting.descricao ?? deleting.categoria}" (${fmtBRL(deleting.valor)}, vencimento ${fmtDate(deleting.data_vencimento)})? Esta ação removerá o lançamento permanentemente.` : ""}
        confirmLabel="Excluir"
        onConfirm={handleDelete}
      />
      <BaixaLoteDialog
        open={baixaLote}
        onOpenChange={setBaixaLote}
        quantidade={pendentesSelecionados.length}
        total={pendentesSelecionados.reduce((s, t) => s + Number(t.valor), 0)}
        onConfirm={confirmarBaixaLote}
      />
    </div>
  );
}

/** Cabeçalho de coluna clicável para ordenação (Fase 2). */
function ThOrdenavel({
  label, k, sortKey, sortDir, onSort,
}: {
  label: string;
  k: "vencimento" | "valor" | "aluno";
  sortKey: "vencimento" | "valor" | "aluno";
  sortDir: "asc" | "desc";
  onSort: (k: "vencimento" | "valor" | "aluno") => void;
}) {
  const ativo = sortKey === k;
  const Icon = ativo ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
  return (
    <th className="px-4 py-3">
      <button
        type="button"
        onClick={() => onSort(k)}
        className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-foreground"
        title={`Ordenar por ${label}${ativo ? (sortDir === "asc" ? " (crescente — clique para inverter)" : " (decrescente — clique para inverter)") : ""}`}
      >
        {label}
        <Icon className="h-3 w-3" />
      </button>
    </th>
  );
}

/** Diálogo de baixa em lote (Fase 2): uma forma e uma data para todos os selecionados. */
function BaixaLoteDialog({
  open, onOpenChange, quantidade, total, onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  quantidade: number;
  total: number;
  onConfirm: (forma: FormaPagamento, data: string) => void | Promise<void>;
}) {
  const [forma, setForma] = useState<FormaPagamento>("pix");
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  async function confirmar() {
    setBusy(true);
    await onConfirm(forma, data);
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dar baixa em lote</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {quantidade} lançamento(s) pendente(s) selecionado(s), total de <strong className="text-foreground">{fmtBRL(total)}</strong>.
            Todos serão marcados como pagos com a mesma forma e data.
          </p>
          <div className="space-y-1.5">
            <Label className="text-xs">Forma de Pagamento</Label>
            <Select value={forma} onValueChange={(v) => setForma(v as FormaPagamento)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {FORMAS_PAGAMENTO.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Data do Pagamento</Label>
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={confirmar} disabled={busy || quantidade === 0}>{busy ? "Salvando…" : `Dar baixa em ${quantidade}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const CATEGORIAS_DESPESA = ["Aluguel", "Salário", "Material", "Marketing", "Utilidades", "Outros"];
const CATEGORIAS_RECEITA = ["Mensalidade", "Matrícula", "Avulso", "Outros"];

function TransacaoDialog({
  open, onOpenChange, defaultTipo, editing, onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultTipo: TipoTrans;
  editing: TransacaoRow | null;
  onSaved: () => void;
}) {
  const isEdit = !!editing;
  const [tipo, setTipo] = useState<TipoTrans>(defaultTipo);
  const [categoria, setCategoria] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [venc, setVenc] = useState(new Date().toISOString().slice(0, 10));
  const [idAluno, setIdAluno] = useState<string>("");
  const [status, setStatus] = useState<"pendente" | "pago">("pendente");
  const [dataPagto, setDataPagto] = useState<string>("");
  const [forma, setForma] = useState<FormaPagamento | "">("");
  const [busy, setBusy] = useState(false);

  const { data: alunos } = useQuery({
    queryKey: ["alunos-min"],
    queryFn: async () => (await supabase.from("alunos").select("id,nome").order("nome")).data ?? [],
  });

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTipo(editing.tipo);
      setCategoria(editing.categoria);
      setDescricao(editing.descricao ?? "");
      setValor(String(editing.valor));
      setVenc(editing.data_vencimento);
      setIdAluno(editing.id_aluno ?? "");
      setStatus(editing.status === "pago" ? "pago" : "pendente");
      setDataPagto(editing.data_pagamento ?? "");
      setForma((editing.forma_pagamento as FormaPagamento) ?? "");
    } else {
      setTipo(defaultTipo);
      setCategoria(defaultTipo === "receita" ? "Avulso" : "Aluguel");
      setDescricao(""); setValor("");
      setVenc(new Date().toISOString().slice(0, 10));
      setIdAluno(""); setStatus("pendente"); setDataPagto(""); setForma("");
    }
  }, [open, editing, defaultTipo]);

  const categorias = tipo === "receita" ? CATEGORIAS_RECEITA : CATEGORIAS_DESPESA;

  async function salvar() {
    if (!valor) return toast.error("Informe o valor");
    if (!categoria) return toast.error("Informe a categoria");
    if (status === "pago" && !forma) return toast.error("Informe a forma de pagamento");
    setBusy(true);
    const payload = {
      tipo, categoria, descricao: descricao || null,
      valor: Number(valor), data_vencimento: venc,
      id_aluno: tipo === "receita" && idAluno ? idAluno : null,
      status,
      data_pagamento: status === "pago" ? (dataPagto || new Date().toISOString().slice(0, 10)) : null,
      forma_pagamento: status === "pago" && forma ? (forma as FormaPagamento) : null,
    };
    const { error } = isEdit
      ? await supabase.from("transacoes").update(payload).eq("id", editing!.id)
      : await supabase.from("transacoes").insert(payload);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(isEdit ? "Lançamento atualizado" : "Lançamento criado");
    onSaved(); onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar Lançamento" : "Novo Lançamento"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {!isEdit && (
            <div className="space-y-1.5">
              <Label className="text-xs">Tipo</Label>
              <Select value={tipo} onValueChange={(v) => { setTipo(v as TipoTrans); setCategoria(v === "receita" ? "Avulso" : "Aluguel"); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="receita">Receita</SelectItem>
                  <SelectItem value="despesa">Despesa</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">Categoria</Label>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {categorias.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {tipo === "receita" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Aluno (opcional)</Label>
              <Select value={idAluno || "none"} onValueChange={(v) => setIdAluno(v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Selecionar aluno" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— sem vínculo —</SelectItem>
                  {(alunos ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">Descrição</Label>
            <Input value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label className="text-xs">Valor</Label><Input type="number" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div>
            <div className="space-y-1.5"><Label className="text-xs">Vencimento</Label><Input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} /></div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as "pendente" | "pago")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pendente">Pendente</SelectItem>
                  <SelectItem value="pago">Pago</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {status === "pago" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Data Pagamento</Label>
                <Input type="date" value={dataPagto} onChange={(e) => setDataPagto(e.target.value)} />
              </div>
            )}
          </div>

          {status === "pago" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Forma de Pagamento</Label>
              <Select value={forma} onValueChange={(v) => setForma(v as FormaPagamento)}>
                <SelectTrigger><SelectValue placeholder="Selecionar forma" /></SelectTrigger>
                <SelectContent>
                  {FORMAS_PAGAMENTO.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={salvar} disabled={busy}>{busy ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
