import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PaginationBar, usePagination } from "@/components/pagination-bar";
import { TableSkeletonRows, EmptyState, KpiSkeleton } from "@/components/ui-states";
import { CalendarCheck, Trash2, Download, Users } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { exportarXLSX } from "@/lib/exportar";
import { fmtDate } from "@/lib/format";

export const Route = createFileRoute("/app/frequencia")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin", "instructor"]}>
      <Frequencia />
    </ProtectedRoute>
  ),
});

function Frequencia() {
  const qc = useQueryClient();
  const [alunoId, setAlunoId] = useState<string>("");
  const [obs, setObs] = useState("");
  const [filtroAluno, setFiltroAluno] = useState<string>("todos");
  const [dataDe, setDataDe] = useState<string>(
    new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10),
  );
  const [dataAte, setDataAte] = useState<string>(new Date().toISOString().slice(0, 10));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Visão da lista (Fase 2): "lista" = check-ins um a um; "por-aluno" =
  // resumo por aluno no período (total, dias distintos, último acesso).
  const [visao, setVisao] = useState<"lista" | "por-aluno">("lista");
  const [removendo, setRemovendo] = useState<{ id: string; alunoNome: string; data_hora: string } | null>(null);

  const { data: alunos } = useQuery({
    queryKey: ["alunos-simple"],
    queryFn: async () => {
      const { data, error } = await supabase.from("alunos").select("id,nome").order("nome");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Alunos ativos = alunos com contrato ativo (ver src/lib/metricas.ts).
  // Antes a tela mostrava o total de alunos cadastrados, o que zerava a
  // confiança no contador ("ALUNOS ATIVOS 0" com alunos na lista).
  const { data: contratosAtivos, isLoading: loadingContratos } = useQuery({
    queryKey: ["frequencia-contratos-ativos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contratos")
        .select("id_aluno")
        .eq("status", "ativo");
      if (error) throw error;
      return data ?? [];
    },
  });
  const alunosAtivos = new Set((contratosAtivos ?? []).map((c) => c.id_aluno)).size;

  // Check-ins do período (todos os alunos). O filtro por aluno é aplicado
  // no cliente, para a visão "por aluno" agregar sobre o mesmo conjunto.
  // Limite alto porque o período padrão é de 30 dias.
  const { data: checkins, isLoading } = useQuery({
    queryKey: ["checkins", dataDe, dataAte],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("checkins")
        .select("id, data_hora, origem, observacao, id_aluno, aluno:alunos(nome)")
        .gte("data_hora", `${dataDe}T00:00:00`)
        .lte("data_hora", `${dataAte}T23:59:59`)
        .order("data_hora", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return data ?? [];
    },
  });

  const checkinsFiltrados = (checkins ?? []).filter(
    (c) => filtroAluno === "todos" || c.id_aluno === filtroAluno,
  );

  // Visão por aluno (Fase 2): total no período, dias distintos com treino,
  // último acesso e média semanal. Ordenado por quem mais treinou.
  // Não há visão por turma: o banco não tem campo de turma (ver relatório).
  const porAluno = useMemo(() => {
    const diasPeriodo = Math.max(1, Math.round((new Date(dataAte).getTime() - new Date(dataDe).getTime()) / 86400000) + 1);
    const mapa = new Map<string, { id: string; nome: string; total: number; dias: Set<string>; ultimo: string }>();
    for (const c of checkins ?? []) {
      const nome = (c.aluno as { nome?: string } | null)?.nome ?? "—";
      const reg = mapa.get(c.id_aluno) ?? { id: c.id_aluno, nome, total: 0, dias: new Set<string>(), ultimo: c.data_hora };
      reg.total += 1;
      reg.dias.add(c.data_hora.slice(0, 10));
      if (c.data_hora > reg.ultimo) reg.ultimo = c.data_hora;
      mapa.set(c.id_aluno, reg);
    }
    return [...mapa.values()]
      .map((r) => ({
        ...r,
        diasDistintos: r.dias.size,
        mediaSemanal: (r.total / (diasPeriodo / 7)).toFixed(1),
      }))
      .sort((a, b) => b.total - a.total);
  }, [checkins, dataDe, dataAte]);

  async function exportar() {
    const base = visao === "por-aluno" ? porAluno : checkinsFiltrados;
    if (base.length === 0) return toast.info("Nada para exportar com os filtros atuais.");
    try {
      const rows = visao === "por-aluno"
        ? porAluno.map((r) => ({
            Aluno: r.nome,
            "Total no período": r.total,
            "Dias distintos": r.diasDistintos,
            "Média semanal": r.mediaSemanal,
            "Último acesso": fmtDate(r.ultimo),
          }))
        : checkinsFiltrados.map((c) => ({
            Data: fmtDate(c.data_hora),
            Hora: new Date(c.data_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
            Aluno: (c.aluno as { nome?: string } | null)?.nome ?? "—",
            Origem: c.origem,
            Observação: c.observacao ?? "",
          }));
      const nome = await exportarXLSX(rows, `frequencia_${dataDe}_a_${dataAte}`, visao === "por-aluno" ? "Por aluno" : "Check-ins");
      toast.success(`Exportado: ${nome} (${rows.length} registros)`);
    } catch (e) {
      toast.error("Falha ao exportar: " + (e as Error).message);
    }
  }

  const totalPeriodo = checkins?.length ?? 0;
  const totalHoje = useMemo(() => {
    const hoje = new Date().toISOString().slice(0, 10);
    return (checkins ?? []).filter((c) => c.data_hora.slice(0, 10) === hoje).length;
  }, [checkins]);

  async function registrar() {
    if (!alunoId) return toast.error("Selecione um aluno");
    const { error } = await supabase.from("checkins").insert({
      id_aluno: alunoId,
      origem: "manual",
      observacao: obs || null,
    });
    if (error) return toast.error(error.message);
    toast.success("Check-in registrado");
    setObs("");
    qc.invalidateQueries({ queryKey: ["checkins"] });
  }

  async function confirmarRemocao() {
    if (!removendo) return;
    const { error } = await supabase.from("checkins").delete().eq("id", removendo.id);
    if (error) toast.error(error.message);
    else {
      toast.success("Check-in removido");
      qc.invalidateQueries({ queryKey: ["checkins"] });
    }
    setRemovendo(null);
  }

  const pag = usePagination(checkinsFiltrados, page, pageSize);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">Frequência</h1>
          <p className="text-sm text-muted-foreground">
            Check-ins manuais e registros vindos da catraca
          </p>
        </div>
        <Button variant="outline" onClick={exportar} disabled={isLoading} title="Exportar o período filtrado em planilha Excel">
          <Download className="mr-2 h-4 w-4" /> Exportar período
        </Button>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
        <StatCard label="Hoje" value={totalHoje} loading={isLoading} />
        <StatCard label="No período" value={totalPeriodo} loading={isLoading} />
        <StatCard label="Alunos ativos" value={alunosAtivos} loading={loadingContratos} hint="com contrato ativo" />
      </div>

      <div className="rounded-lg border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <CalendarCheck className="h-4 w-4 text-primary" />
          <h2 className="font-semibold">Registrar check-in manual</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
          <div className="space-y-1.5">
            <Label className="text-xs">Aluno</Label>
            <Select value={alunoId} onValueChange={setAlunoId}>
              <SelectTrigger><SelectValue placeholder="Selecione um aluno" /></SelectTrigger>
              <SelectContent>
                {alunos?.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Observação (opcional)</Label>
            <Textarea rows={1} value={obs} onChange={(e) => setObs(e.target.value)}
              placeholder="Ex: aula extra, treino privado…" />
          </div>
          <Button onClick={registrar}>Registrar</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
        <div className="space-y-1.5">
          <Label className="text-xs">De</Label>
          <Input type="date" value={dataDe} onChange={(e) => setDataDe(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Até</Label>
          <Input type="date" value={dataAte} onChange={(e) => setDataAte(e.target.value)} />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label className="text-xs">Filtrar por aluno</Label>
          <Select value={filtroAluno} onValueChange={setFiltroAluno}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os alunos</SelectItem>
              {alunos?.map((a) => (
                <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Alternância de visão (Fase 2) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-1">
          <Button size="sm" variant={visao === "lista" ? "default" : "ghost"} onClick={() => setVisao("lista")}>
            <CalendarCheck className="mr-1 h-3 w-3" /> Lista
          </Button>
          <Button size="sm" variant={visao === "por-aluno" ? "default" : "ghost"} onClick={() => setVisao("por-aluno")}>
            <Users className="mr-1 h-3 w-3" /> Por aluno
          </Button>
        </div>
        {visao === "por-aluno" && (
          <p className="text-xs text-muted-foreground">
            Resumo por aluno no período. Clique num aluno para ver os check-ins dele na lista.
            Não há visão por turma: o banco não tem campo de turma.
          </p>
        )}
      </div>

      {visao === "por-aluno" ? (
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Aluno</th>
                <th className="px-4 py-3">Treinos no período</th>
                <th className="px-4 py-3">Dias distintos</th>
                <th className="px-4 py-3">Média semanal</th>
                <th className="px-4 py-3">Último acesso</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <TableSkeletonRows rows={8} cols={5} />}
              {!isLoading && porAluno.length === 0 && (
                <tr><td colSpan={5}>
                  <EmptyState
                    title="Nenhum check-in no período."
                    hint="Ajuste o período. Check-ins da catraca aparecem aqui automaticamente quando o aluno passa na portaria."
                  />
                </td></tr>
              )}
              {porAluno.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer border-t border-border hover:bg-muted/30"
                  onClick={() => { setFiltroAluno(r.id); setVisao("lista"); setPage(1); }}
                  title={`Ver os check-ins de ${r.nome} na lista`}
                >
                  <td className="px-4 py-3 font-medium">{r.nome}</td>
                  <td className="px-4 py-3 font-bold">{r.total}</td>
                  <td className="px-4 py-3">{r.diasDistintos}</td>
                  <td className="px-4 py-3">{r.mediaSemanal}x</td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtDate(r.ultimo)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      ) : (
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Data / Hora</th>
              <th className="px-4 py-3">Aluno</th>
              <th className="px-4 py-3">Origem</th>
              <th className="px-4 py-3">Observação</th>
              <th className="px-4 py-3 w-12"></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <TableSkeletonRows rows={8} cols={5} />}
            {!isLoading && pag.pageItems.length === 0 && (
              <tr><td colSpan={5}>
                <EmptyState
                  title="Nenhum check-in no período."
                  hint="Ajuste o período ou o aluno filtrado. Check-ins da catraca aparecem aqui automaticamente quando o aluno passa na portaria."
                />
              </td></tr>
            )}
            {pag.pageItems.map((c) => {
              const d = new Date(c.data_hora);
              const aluno = c.aluno as { nome?: string } | null;
              return (
                <tr key={c.id} className="border-t border-border hover:bg-muted/30">
                  <td className="px-4 py-3 whitespace-nowrap">
                    {d.toLocaleDateString("pt-BR")}{" "}
                    <span className="text-muted-foreground">{d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                  </td>
                  <td className="px-4 py-3 font-medium">{aluno?.nome ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span className={[
                      "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                      c.origem === "catraca" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                    ].join(" ")}>
                      {c.origem}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{c.observacao ?? "—"}</td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="ghost" size="icon" className="h-8 w-8"
                      title={`Remover check-in de ${aluno?.nome ?? "aluno"} em ${d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`}
                      aria-label={`Remover check-in de ${aluno?.nome ?? "aluno"}`}
                      onClick={() => setRemovendo({ id: c.id, alunoNome: aluno?.nome ?? "aluno", data_hora: c.data_hora })}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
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
      )}

      <ConfirmDialog
        open={!!removendo}
        onOpenChange={(v) => { if (!v) setRemovendo(null); }}
        title="Remover check-in"
        description={removendo ? `Remover o check-in de "${removendo.alunoNome}" em ${fmtDate(removendo.data_hora)} às ${new Date(removendo.data_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}? A frequência do aluno no período será recalculada.` : ""}
        confirmLabel="Remover"
        onConfirm={confirmarRemocao}
      />
    </div>
  );
}

function StatCard({ label, value, loading, hint }: { label: string; value: number; loading?: boolean; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      {loading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{value}</p>}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
