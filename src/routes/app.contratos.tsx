import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Search, X, FileText, Ban, RefreshCw, History, ListOrdered, ArrowLeftRight, AlertTriangle } from "lucide-react";
import { useState } from "react";
import { fmtBRL, fmtDate } from "@/lib/format";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PaginationBar, usePagination } from "@/components/pagination-bar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { TableSkeletonRows, EmptyState, KpiSkeleton } from "@/components/ui-states";
import { valorMensalContrato, receitaPrevistaMes, proximaCobrancaISO } from "@/lib/metricas";
import { RenovarContratoDialog } from "@/components/renovar-contrato-dialog";
import { RenovacaoToggle } from "@/components/renovacao-toggle";
import { ContratoParcelasDialog } from "@/components/contrato-parcelas-dialog";
import { ContratoHistoricoDialog } from "@/components/contrato-historico-dialog";
import { TrocarPlanoDialog } from "@/components/trocar-plano-dialog";

export const Route = createFileRoute("/app/contratos")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Contratos />
    </ProtectedRoute>
  ),
});

interface ContratoRow {
  id: string;
  id_aluno: string;
  id_plano: string;
  status: "ativo" | "cancelado";
  data_inicio: string;
  data_fim: string;
  dia_vencimento: number;
  valor_total: number;
  renovacao_automatica: boolean | null;
  data_cancelamento: string | null;
  alunos: { nome: string } | null;
  planos: { nome: string; duracao_meses: number } | null;
}

function Contratos() {
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [statusF, setStatusF] = useState<"todos" | "ativo" | "cancelado">("todos");
  const [planoF, setPlanoF] = useState<string>("todos");
  const [soVencendo, setSoVencendo] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [cancelando, setCancelando] = useState<ContratoRow | null>(null);
  const [renovando, setRenovando] = useState<ContratoRow | null>(null);
  const [vendoParcelas, setVendoParcelas] = useState<ContratoRow | null>(null);
  const [vendoHistorico, setVendoHistorico] = useState<ContratoRow | null>(null);
  const [trocandoPlano, setTrocandoPlano] = useState<ContratoRow | null>(null);

  const { data: contratos, isLoading } = useQuery({
    queryKey: ["contratos-list"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contratos")
        .select("id,id_aluno,id_plano,status,data_inicio,data_fim,dia_vencimento,valor_total,renovacao_automatica,data_cancelamento,alunos(nome),planos(nome,duracao_meses)")
        .order("data_inicio", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ContratoRow[];
    },
  });

  // Último vencimento gerado de cada contrato — para mostrar a próxima
  // cobrança dos contratos contínuos (cobrança recorrente).
  const { data: ultimasParcelas } = useQuery({
    queryKey: ["contratos-ultimas-parcelas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transacoes")
        .select("id_contrato,data_vencimento")
        .eq("tipo", "receita")
        .eq("categoria", "Mensalidade")
        .order("data_vencimento", { ascending: false });
      if (error) throw error;
      const map = new Map<string, string>();
      for (const t of (data ?? []) as Array<{ id_contrato: string | null; data_vencimento: string }>) {
        if (t.id_contrato && !map.has(t.id_contrato)) map.set(t.id_contrato, t.data_vencimento);
      }
      return map;
    },
  });

  const filtrosAtivos = busca !== "" || statusF !== "todos" || planoF !== "todos" || soVencendo;
  function limparFiltros() {
    setBusca(""); setStatusF("todos"); setPlanoF("todos"); setSoVencendo(false); setPage(1);
  }

  const hoje = new Date().toISOString().slice(0, 10);
  const fimDoMes = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);
  const limiteRenovacao = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  const filtered = (contratos ?? []).filter((c) => {
    if (statusF !== "todos" && c.status !== statusF) return false;
    if (planoF !== "todos" && c.id_plano !== planoF) return false;
    // Vencendo em 30 dias: contrato com prazo, ativo, com data_fim no
    // intervalo (já vencido no calendário também aparece aqui).
    if (soVencendo && !(c.status === "ativo" && !c.renovacao_automatica && c.data_fim <= limiteRenovacao)) return false;
    if (busca) {
      const q = busca.toLowerCase();
      const hay = `${c.alunos?.nome ?? ""} ${c.planos?.nome ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Planos existentes, para o filtro (Fase 3, item 2).
  const planosFiltro = [...new Map((contratos ?? []).map((c) => [c.id_plano, c.planos?.nome ?? "—"])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const ativos = (contratos ?? []).filter((c) => c.status === "ativo");
  // Mesma fórmula do Dashboard (ver src/lib/metricas.ts): contrato contínuo
  // conta sempre; contrato com prazo só enquanto vigente.
  const receitaPrevista = receitaPrevistaMes(
    ativos.map((c) => ({
      valor_total: c.valor_total,
      duracao_meses: c.planos?.duracao_meses ?? 1,
      status: c.status,
      data_fim: c.data_fim,
      renovacao_automatica: c.renovacao_automatica,
    })),
    fimDoMes,
  );
  // Renovar aparece para contratos com prazo terminando em até 30 dias
  // (limiteRenovacao definido acima, junto aos filtros).

  const pag = usePagination(filtered, page, pageSize);

  async function confirmarCancelamento() {
    if (!cancelando) return;
    const { error } = await supabase
      .from("contratos")
      .update({ status: "cancelado", data_cancelamento: new Date().toISOString().slice(0, 10) })
      .eq("id", cancelando.id);
    if (error) toast.error(error.message);
    else {
      // A rotina de cobrança recorrente só olha contratos ativos: a partir
      // daqui não nasce mais nenhuma cobrança. A parcela do mês corrente,
      // se já gerada, permanece devida no Financeiro.
      toast.success("Contrato cancelado — nenhuma cobrança nova será gerada");
      qc.invalidateQueries({ queryKey: ["contratos-list"] });
      qc.invalidateQueries({ queryKey: ["contratos-ultimas-parcelas"] });
      qc.invalidateQueries({ queryKey: ["dash-contratos"] });
      qc.invalidateQueries({ queryKey: ["alunos-list"] });
    }
    setCancelando(null);
  }

  function aposRenovar() {
    qc.invalidateQueries({ queryKey: ["contratos-list"] });
    qc.invalidateQueries({ queryKey: ["contratos-ultimas-parcelas"] });
    qc.invalidateQueries({ queryKey: ["dash-contratos"] });
    qc.invalidateQueries({ queryKey: ["transacoes"] });
    qc.invalidateQueries({ queryKey: ["alunos-list"] });
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">Contratos</h1>
          <p className="text-sm text-muted-foreground">Contratos dos alunos com a academia</p>
        </div>
      </header>

      {/* Resumo — mesmos números do Dashboard (ver src/lib/metricas.ts) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Contratos ativos</p>
          {isLoading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{ativos.length}</p>}
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Receita prevista (mês)</p>
          {isLoading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{fmtBRL(receitaPrevista)}</p>}
          <p className="text-xs text-muted-foreground">Soma do valor mensal dos contratos ativos</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Total de contratos</p>
          {isLoading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{contratos?.length ?? 0}</p>}
        </div>
      </div>

      {/* Destaque: contratos com prazo terminando em até 30 dias (Fase 3, item 2) */}
      {(() => {
        const vencendo = (contratos ?? []).filter(
          (c) => c.status === "ativo" && !c.renovacao_automatica && c.data_fim <= limiteRenovacao,
        );
        if (vencendo.length === 0) return null;
        return (
          <button
            type="button"
            onClick={() => { setSoVencendo(!soVencendo); setPage(1); }}
            className={[
              "flex w-full items-center gap-2 rounded-lg border p-3 text-left text-sm",
              soVencendo ? "border-warning bg-warning/10" : "border-warning/50 bg-warning/5 hover:bg-warning/10",
            ].join(" ")}
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
            <span>
              <strong>{vencendo.length} contrato(s) com prazo terminando em até 30 dias</strong>
              {" — clique para filtrar só eles e renovar antes do fim."}
            </span>
          </button>
        );
      })()}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-5">
        <div className="space-y-1.5 md:col-span-2">
          <Label className="text-xs">Buscar contrato</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar por aluno ou plano…"
              value={busca} onChange={(e) => { setBusca(e.target.value); setPage(1); }} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Status do contrato</Label>
          <Select value={statusF} onValueChange={(v) => { setStatusF(v as typeof statusF); setPage(1); }}>
            <SelectTrigger><SelectValue placeholder="Status do contrato" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos (ativos e cancelados)</SelectItem>
              <SelectItem value="ativo">Ativos</SelectItem>
              <SelectItem value="cancelado">Cancelados</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Plano</Label>
          <Select value={planoF} onValueChange={(v) => { setPlanoF(v); setPage(1); }}>
            <SelectTrigger><SelectValue placeholder="Plano" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os planos</SelectItem>
              {planosFiltro.map(([id, nome]) => (
                <SelectItem key={id} value={id}>{nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end">
          {filtrosAtivos && (
            <Button variant="ghost" size="sm" onClick={limparFiltros}>
              <X className="mr-1 h-3 w-3" /> Limpar filtros
            </Button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[940px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Aluno</th>
                <th className="px-4 py-3">Plano</th>
                <th className="px-4 py-3">Início</th>
                <th className="px-4 py-3">Vencimento</th>
                <th className="px-4 py-3">Valor mensal</th>
                <th className="px-4 py-3">Valor total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Renovação</th>
                <th className="px-4 py-3 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <TableSkeletonRows rows={8} cols={9} />}
              {!isLoading && pag.pageItems.length === 0 && (
                <tr><td colSpan={9}>
                  <EmptyState
                    title="Nenhum contrato encontrado."
                    hint={filtrosAtivos ? "Ajuste ou limpe os filtros." : "Nenhum contrato cadastrado ainda. Contratos são criados ao trocar o plano do aluno."}
                    action={filtrosAtivos ? (
                      <Button variant="outline" size="sm" onClick={limparFiltros}>
                        <X className="mr-1 h-3 w-3" /> Limpar filtros
                      </Button>
                    ) : undefined}
                  />
                </td></tr>
              )}
              {pag.pageItems.map((c) => {
                // Contrato contínuo nunca "vence" no calendário: só para
                // quando é cancelado.
                const vencido = c.status === "ativo" && !c.renovacao_automatica && c.data_fim < hoje;
                const podeRenovar = c.status === "ativo" && !c.renovacao_automatica && c.data_fim <= limiteRenovacao;
                const proxima = c.renovacao_automatica
                  ? proximaCobrancaISO(ultimasParcelas?.get(c.id), c.dia_vencimento)
                  : null;
                const mensal = valorMensalContrato({
                  valor_total: c.valor_total,
                  duracao_meses: c.planos?.duracao_meses ?? 1,
                  status: c.status,
                  data_fim: c.data_fim,
                  renovacao_automatica: c.renovacao_automatica,
                });
                return (
                  <tr key={c.id} className="border-t border-border hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium">{c.alunos?.nome ?? "—"}</td>
                    <td className="px-4 py-3">
                      {c.planos?.nome ?? "—"}
                      {c.renovacao_automatica && (
                        <span className="mt-1 block w-fit rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
                          Renovação automática
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">{fmtDate(c.data_inicio)}</td>
                    <td className="px-4 py-3">
                      {c.renovacao_automatica ? (
                        <>
                          Contínuo
                          <span className="block text-xs text-muted-foreground">dia {c.dia_vencimento} de cada mês</span>
                          {proxima && (
                            <span className="block text-xs text-muted-foreground">próx. cobrança {fmtDate(proxima)}</span>
                          )}
                        </>
                      ) : (
                        <>
                          {fmtDate(c.data_fim)}
                          <span className="block text-xs text-muted-foreground">dia {c.dia_vencimento} de cada mês</span>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium">{fmtBRL(mensal)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{fmtBRL(c.valor_total)}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        c.status === "ativo" && !vencido ? "bg-success/15 text-success"
                        : c.status === "ativo" ? "bg-warning/15 text-warning"
                        : "bg-muted text-muted-foreground",
                      ].join(" ")}>
                        {c.status === "ativo" ? (vencido ? "Ativo · vencido" : "Ativo") : "Cancelado"}
                      </span>
                      {c.status === "cancelado" && c.data_cancelamento && (
                        <span className="block text-xs text-muted-foreground">em {fmtDate(c.data_cancelamento)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <RenovacaoToggle
                        contratoId={c.id}
                        renovacao={!!c.renovacao_automatica}
                        alunoNome={c.alunos?.nome ?? "—"}
                        planoNome={c.planos?.nome ?? "—"}
                        dataFim={c.renovacao_automatica ? null : c.data_fim}
                        disabled={!(c.status === "ativo" && !vencido)}
                        disabledReason={
                          c.status === "cancelado"
                            ? "Contrato cancelado — a renovação não se aplica"
                            : "Contrato com prazo encerrado — use Renovar para criar a continuidade"
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Histórico de contratos deste aluno" aria-label={`Histórico de contratos de ${c.alunos?.nome ?? "aluno"}`} onClick={() => setVendoHistorico(c)}>
                          <History className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Ver parcelas deste contrato" aria-label={`Ver parcelas do contrato de ${c.alunos?.nome ?? "aluno"}`} onClick={() => setVendoParcelas(c)}>
                          <ListOrdered className="h-4 w-4" />
                        </Button>
                        {c.status === "ativo" && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="Trocar plano deste aluno" aria-label={`Trocar plano de ${c.alunos?.nome ?? "aluno"}`} onClick={() => setTrocandoPlano(c)}>
                            <ArrowLeftRight className="h-4 w-4" />
                          </Button>
                        )}
                        {podeRenovar && (
                          <Button variant="outline" size="sm" onClick={() => setRenovando(c)} title="Encerrar este contrato e criar a continuidade como mensal contínuo">
                            <RefreshCw className="mr-1 h-3 w-3" /> Renovar
                          </Button>
                        )}
                        {c.status === "ativo" && (
                          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelando(c)}>
                            <Ban className="mr-1 h-3 w-3" /> Cancelar
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={pag.page} totalPages={pag.totalPages} total={pag.total}
          from={pag.from} to={pag.to} pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
        />
      </div>

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Receita prevista do mês = soma do valor mensal (valor total ÷ duração do plano) dos contratos ativos e vigentes.
        Contrato com “Renovação automática” conta sempre — ele gera uma cobrança nova todo mês até ser cancelado.
        O interruptor na coluna Renovação liga ou desliga essa geração por contrato (só para contratos ativos e vigentes).
        A mesma definição é usada no Dashboard — ver src/lib/metricas.ts.
      </p>

      <ConfirmDialog
        open={!!cancelando}
        onOpenChange={(v) => { if (!v) setCancelando(null); }}
        title="Cancelar contrato"
        description={`Cancelar o contrato de "${cancelando?.alunos?.nome}" (${cancelando?.planos?.nome})? A partir daqui nenhuma cobrança nova será gerada. A parcela do mês corrente, se já gerada, permanece devida no Financeiro.`}
        confirmLabel="Cancelar contrato"
        onConfirm={confirmarCancelamento}
      />

      <RenovarContratoDialog
        open={!!renovando}
        onOpenChange={(v) => { if (!v) setRenovando(null); }}
        onSaved={aposRenovar}
        contrato={renovando ? {
          id: renovando.id,
          id_aluno: renovando.id_aluno,
          data_fim: renovando.data_fim,
          dia_vencimento: renovando.dia_vencimento,
          valor_total: renovando.valor_total,
          alunoNome: renovando.alunos?.nome ?? "—",
          planoNome: renovando.planos?.nome ?? "—",
        } : null}
      />

      <ContratoParcelasDialog
        open={!!vendoParcelas}
        onOpenChange={(v) => { if (!v) setVendoParcelas(null); }}
        contratoId={vendoParcelas?.id ?? null}
        alunoNome={vendoParcelas?.alunos?.nome}
        planoNome={vendoParcelas?.planos?.nome}
      />

      <ContratoHistoricoDialog
        open={!!vendoHistorico}
        onOpenChange={(v) => { if (!v) setVendoHistorico(null); }}
        alunoId={vendoHistorico?.id_aluno ?? null}
        alunoNome={vendoHistorico?.alunos?.nome}
      />

      <TrocarPlanoDialog
        open={!!trocandoPlano}
        onOpenChange={(v) => { if (!v) setTrocandoPlano(null); }}
        onSaved={aposRenovar}
        alunoId={trocandoPlano?.id_aluno ?? null}
        alunoNome={trocandoPlano?.alunos?.nome}
      />
    </div>
  );
}
