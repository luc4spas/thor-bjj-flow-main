import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { fmtBRL } from "@/lib/format";
import { corFaixa } from "@/lib/faixas";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from "recharts";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileSpreadsheet, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { KpiSkeleton, EmptyState } from "@/components/ui-states";
import { Skeleton } from "@/components/ui/skeleton";
import { exportarXLSX } from "@/lib/exportar";
import { receitaPrevistaMes } from "@/lib/metricas";
import { fmtDate } from "@/lib/format";

export const Route = createFileRoute("/app/relatorios")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Relatorios />
    </ProtectedRoute>
  ),
});

function Relatorios() {
  // Período padrão = mês atual (Fase 1: nunca abrir com datas vazias).
  const hoje = new Date();
  const mesPadrao = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
  const [mes, setMes] = useState(mesPadrao);

  const [ano, mesNum] = mes.split("-").map(Number);
  const inicioMes = `${mes}-01`;
  const fimMes = new Date(ano, mesNum, 0).toISOString().slice(0, 10);
  const mesAnterior = new Date(ano, mesNum - 2, 1);
  const mesAnteriorStr = `${mesAnterior.getFullYear()}-${String(mesAnterior.getMonth() + 1).padStart(2, "0")}`;
  const inicioMesAnterior = `${mesAnteriorStr}-01`;
  const fimMesAnterior = new Date(mesAnterior.getFullYear(), mesAnterior.getMonth() + 1, 0).toISOString().slice(0, 10);

  const { data: trans, isLoading: lT } = useQuery({
    queryKey: ["rel-trans"],
    queryFn: async () => {
      const { data } = await supabase.from("transacoes").select("tipo,valor,status,data_vencimento,data_pagamento,id_contrato,id_aluno");
      return data ?? [];
    },
  });
  const { data: alunos, isLoading: lA } = useQuery({
    queryKey: ["rel-alunos"],
    queryFn: async () => (await supabase.from("alunos").select("id,nome,faixa,created_at")).data ?? [],
  });
  const { data: checkins, isLoading: lCk } = useQuery({
    queryKey: ["rel-checkins", mes],
    queryFn: async () => {
      const { data, error } = await supabase.from("checkins").select("id_aluno,data_hora")
        .gte("data_hora", `${inicioMes}T00:00:00`).lte("data_hora", `${fimMes}T23:59:59`).limit(5000);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: checkinsAnt, isLoading: lCkA } = useQuery({
    queryKey: ["rel-checkins-ant", mes],
    queryFn: async () => {
      const { data, error } = await supabase.from("checkins").select("id_aluno,data_hora")
        .gte("data_hora", `${inicioMesAnterior}T00:00:00`).lte("data_hora", `${fimMesAnterior}T23:59:59`).limit(5000);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: contratos, isLoading: lC } = useQuery({
    queryKey: ["rel-contratos"],
    queryFn: async () => (await supabase.from("contratos").select("id,id_aluno,id_plano,status,data_inicio,data_fim,data_cancelamento,valor_total,renovacao_automatica")).data ?? [],
  });
  const { data: planos } = useQuery({
    queryKey: ["rel-planos"],
    queryFn: async () => (await supabase.from("planos").select("id,nome,duracao_meses")).data ?? [],
  });
  const isLoading = lT || lA || lCk || lCkA || lC;

  const tList = trans ?? [];
  const aList = alunos ?? [];
  const cList = contratos ?? [];
  const nomeAluno = new Map(aList.map((a) => [a.id, a.nome]));
  const planoById = new Map((planos ?? []).map((p) => [p.id, p]));

  // --- Financeiro do mês (mesma definição do Dashboard, ver metricas.ts)
  const fimDoMesDate = new Date(ano, mesNum, 0);
  const receitaPrevista = receitaPrevistaMes(
    cList.map((c) => ({
      valor_total: c.valor_total,
      duracao_meses: planoById.get(c.id_plano)?.duracao_meses ?? 1,
      status: c.status,
      data_fim: c.data_fim,
      renovacao_automatica: c.renovacao_automatica,
    })),
    fimDoMesDate,
  );
  const recebidoMes = tList
    .filter((t) => t.tipo === "receita" && t.status === "pago" && t.data_pagamento && t.data_pagamento.slice(0, 10) >= inicioMes && t.data_pagamento.slice(0, 10) <= fimMes)
    .reduce((s, t) => s + Number(t.valor), 0);
  const recebidoMesAnterior = tList
    .filter((t) => t.tipo === "receita" && t.status === "pago" && t.data_pagamento && t.data_pagamento.slice(0, 10) >= inicioMesAnterior && t.data_pagamento.slice(0, 10) <= fimMesAnterior)
    .reduce((s, t) => s + Number(t.valor), 0);

  // --- Frequência por aluno no período (Fase 3, item 5)
  const frequenciaPorAluno = useMemo(() => {
    const diasPeriodo = Math.max(1, Math.round((new Date(fimMes).getTime() - new Date(inicioMes).getTime()) / 86400000) + 1);
    const mapa = new Map<string, { total: number; dias: Set<string>; ultimo: string }>();
    for (const c of checkins ?? []) {
      const reg = mapa.get(c.id_aluno) ?? { total: 0, dias: new Set<string>(), ultimo: c.data_hora };
      reg.total += 1;
      reg.dias.add(c.data_hora.slice(0, 10));
      if (c.data_hora > reg.ultimo) reg.ultimo = c.data_hora;
      mapa.set(c.id_aluno, reg);
    }
    return [...mapa.entries()]
      .map(([id, r]) => ({
        aluno: nomeAluno.get(id) ?? "—",
        total: r.total,
        diasDistintos: r.dias.size,
        mediaSemanal: (r.total / (diasPeriodo / 7)).toFixed(1),
        ultimoAcesso: r.ultimo.slice(0, 10),
      }))
      .sort((x, y) => y.total - x.total);
  }, [checkins, inicioMes, fimMes]);
  const totalCheckinsMes = (checkins ?? []).length;
  const totalCheckinsAnt = (checkinsAnt ?? []).length;

  // --- Inadimplência por faixa de atraso (Fase 3, item 5)
  const FAIXAS_ATRASO = [
    { rotulo: "1 a 15 dias", min: 1, max: 15 },
    { rotulo: "16 a 30 dias", min: 16, max: 30 },
    { rotulo: "31 a 60 dias", min: 31, max: 60 },
    { rotulo: "Mais de 60 dias", min: 61, max: Number.POSITIVE_INFINITY },
  ] as const;
  const inadimplenciaPorFaixa = useMemo(() => {
    const hojeStr = new Date().toISOString().slice(0, 10);
    return FAIXAS_ATRASO.map((f) => {
      const itens = tList.filter((t) => {
        if (t.tipo !== "receita" || t.status !== "pendente") return false;
        const dias = Math.floor((Date.parse(`${hojeStr}T00:00:00Z`) - Date.parse(`${t.data_vencimento.slice(0, 10)}T00:00:00Z`)) / 86400000);
        return dias >= f.min && dias <= f.max;
      });
      return {
        faixa: f.rotulo,
        quantidade: itens.length,
        valor: itens.reduce((s, t) => s + Number(t.valor), 0),
        alunos: [...new Set(itens.map((t) => t.id_aluno).filter(Boolean))].length,
      };
    });
  }, [tList]);
  const inadimplenciaTotal = inadimplenciaPorFaixa.reduce((s, f) => s + f.valor, 0);

  // --- Financeiro por mês, últimos 6 meses (Fase 3, item 5)
  const financeiroPorMes = useMemo(() => {
    return Array.from({ length: 6 }).map((_, idx) => {
      const d = new Date(ano, mesNum - 1 - (5 - idx), 1);
      const ini = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
      const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
      const recebido = tList
        .filter((t) => t.tipo === "receita" && t.status === "pago" && t.data_pagamento && t.data_pagamento.slice(0, 10) >= ini && t.data_pagamento.slice(0, 10) <= fim)
        .reduce((s, t) => s + Number(t.valor), 0);
      const previsto = tList
        .filter((t) => t.tipo === "receita" && t.data_vencimento >= ini && t.data_vencimento <= fim)
        .reduce((s, t) => s + Number(t.valor), 0);
      return { mes: d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }), recebido, previsto };
    });
  }, [tList, ano, mesNum]);

  // --- Financeiro por plano no período (Fase 3, item 5)
  const financeiroPorPlano = useMemo(() => {
    const contratoPlano = new Map(cList.map((c) => [c.id, c.id_plano]));
    const mapa = new Map<string, { recebido: number; previsto: number }>();
    for (const t of tList) {
      if (t.tipo !== "receita") continue;
      const planoId = t.id_contrato ? contratoPlano.get(t.id_contrato) : undefined;
      const nome = planoId ? (planoById.get(planoId)?.nome ?? "Sem plano") : "Avulso";
      const reg = mapa.get(nome) ?? { recebido: 0, previsto: 0 };
      if (t.status === "pago" && t.data_pagamento && t.data_pagamento.slice(0, 10) >= inicioMes && t.data_pagamento.slice(0, 10) <= fimMes) {
        reg.recebido += Number(t.valor);
      }
      if (t.data_vencimento >= inicioMes && t.data_vencimento <= fimMes) reg.previsto += Number(t.valor);
      mapa.set(nome, reg);
    }
    return [...mapa.entries()]
      .map(([plano, v]) => ({ plano, recebido: v.recebido, previsto: v.previsto }))
      .sort((a, b) => b.recebido - a.recebido);
  }, [tList, cList, inicioMes, fimMes]);

  // --- Evasão e retenção (Fase 3, item 5)
  // Aproximação documentada: ativos no início do mês = ativos hoje +
  // cancelados no mês (contratos que começaram e terminaram dentro do
  // mês não entram na conta).
  const novosMes = aList.filter((a) => a.created_at.slice(0, 10) >= inicioMes && a.created_at.slice(0, 10) <= fimMes).length;
  const canceladosMes = cList.filter((c) => c.status === "cancelado" && c.data_cancelamento && c.data_cancelamento >= inicioMes && c.data_cancelamento <= fimMes).length;
  const ativosFim = cList.filter((c) => c.status === "ativo").length;
  const ativosInicio = ativosFim + canceladosMes;
  const taxaRetencao = ativosInicio > 0 ? ((1 - canceladosMes / ativosInicio) * 100).toFixed(1) : "—";

  const porFaixa = Object.entries((alunos ?? []).reduce<Record<string, number>>((acc, a) => {
    acc[a.faixa] = (acc[a.faixa] ?? 0) + 1;
    return acc;
  }, {})).map(([faixa, qtd]) => ({ faixa, qtd }));

  async function exportarSecao(nome: string, rows: Record<string, unknown>[]) {
    if (rows.length === 0) return toast.info("Nada para exportar neste período.");
    try {
      await exportarXLSX(rows, `${nome}_${mes}`);
      toast.success("Relatório exportado");
    } catch (e) {
      toast.error(`Erro ao exportar: ${(e as Error).message}`);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">Relatórios</h1>
          <p className="text-sm text-muted-foreground">Frequência, inadimplência, financeiro e retenção</p>
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-xs text-muted-foreground">Mês</Label>
          <Input type="month" value={mes} max={mesPadrao} onChange={(e) => e.target.value && setMes(e.target.value)} className="w-44" />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
        <Kpi title="Recebido no mês" value={fmtBRL(recebidoMes)} loading={isLoading} hint={`Mês anterior: ${fmtBRL(recebidoMesAnterior)}`} />
        <Kpi title="Receita prevista (mês)" value={fmtBRL(receitaPrevista)} loading={isLoading} hint="Soma do valor mensal dos contratos ativos" />
        <Kpi title="Inadimplência vencida" value={fmtBRL(inadimplenciaTotal)} loading={isLoading} hint={`${inadimplenciaPorFaixa.reduce((s, f) => s + f.quantidade, 0)} parcela(s) em atraso`} />
        <Kpi title="Retenção no mês" value={typeof taxaRetencao === "string" && taxaRetencao !== "—" ? `${taxaRetencao}%` : taxaRetencao} loading={isLoading} hint={`${canceladosMes} contrato(s) cancelado(s) no mês`} />
      </div>

      {/* Frequência por aluno no período */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Frequência por aluno — {mes}</CardTitle>
            <CardDescription>
              {totalCheckinsMes} check-ins no mês (mês anterior: {totalCheckinsAnt})
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => exportarSecao("frequencia_por_aluno", frequenciaPorAluno.map((r) => ({
            Aluno: r.aluno, "Total de treinos": r.total, "Dias distintos": r.diasDistintos, "Média semanal": r.mediaSemanal, "Último acesso": r.ultimoAcesso,
          })))}>
            <Download className="mr-1 h-3 w-3" /> Exportar
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : frequenciaPorAluno.length === 0 ? (
            <EmptyState title="Sem check-ins neste mês." hint="A frequência aparece quando os alunos passam na catraca." />
          ) : (
            <div className="max-h-80 overflow-x-auto overflow-y-auto rounded-md border">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr><th className="px-3 py-2">Aluno</th><th className="px-3 py-2">Treinos</th><th className="px-3 py-2">Dias distintos</th><th className="px-3 py-2">Média semanal</th><th className="px-3 py-2">Último acesso</th></tr>
                </thead>
                <tbody>
                  {frequenciaPorAluno.map((r) => (
                    <tr key={r.aluno} className="border-t border-border">
                      <td className="px-3 py-2 font-medium">{r.aluno}</td>
                      <td className="px-3 py-2">{r.total}</td>
                      <td className="px-3 py-2">{r.diasDistintos}</td>
                      <td className="px-3 py-2">{r.mediaSemanal}x</td>
                      <td className="px-3 py-2 text-muted-foreground">{fmtDate(r.ultimoAcesso)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Inadimplência por faixa de atraso */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Inadimplência por faixa de atraso</CardTitle>
              <CardDescription>Total em atraso: {fmtBRL(inadimplenciaTotal)}</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => exportarSecao("inadimplencia_por_atraso", inadimplenciaPorFaixa.map((f) => ({
              "Faixa de atraso": f.faixa, Parcelas: f.quantidade, Alunos: f.alunos, Valor: f.valor,
            })))}>
              <Download className="mr-1 h-3 w-3" /> Exportar
            </Button>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr><th className="px-2 py-2">Atraso</th><th className="px-2 py-2">Parcelas</th><th className="px-2 py-2">Alunos</th><th className="px-2 py-2 text-right">Valor</th></tr>
                </thead>
                <tbody>
                  {inadimplenciaPorFaixa.map((f) => (
                    <tr key={f.faixa} className="border-t border-border">
                      <td className="px-2 py-2 font-medium">{f.faixa}</td>
                      <td className="px-2 py-2">{f.quantidade}</td>
                      <td className="px-2 py-2">{f.alunos}</td>
                      <td className="px-2 py-2 text-right font-medium">{fmtBRL(f.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {/* Evasão e retenção */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Evasão e retenção — {mes}</CardTitle>
              <CardDescription>Taxa de retenção: {taxaRetencao === "—" ? "—" : `${taxaRetencao}%`}</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => exportarSecao("evasao_retencao", [{
              Mês: mes, "Alunos novos": novosMes, "Contratos cancelados": canceladosMes,
              "Contratos ativos no fim do mês": ativosFim, "Taxa de retenção (%)": taxaRetencao,
            }])}>
              <Download className="mr-1 h-3 w-3" /> Exportar
            </Button>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between border-b border-border pb-2"><span className="text-muted-foreground">Alunos novos no mês</span><strong>{novosMes}</strong></div>
                <div className="flex justify-between border-b border-border pb-2"><span className="text-muted-foreground">Contratos cancelados no mês</span><strong>{canceladosMes}</strong></div>
                <div className="flex justify-between border-b border-border pb-2"><span className="text-muted-foreground">Contratos ativos no fim do mês</span><strong>{ativosFim}</strong></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Taxa de retenção</span><strong>{taxaRetencao === "—" ? "—" : `${taxaRetencao}%`}</strong></div>
                <p className="text-xs text-muted-foreground">
                  Retenção = 1 − cancelados ÷ ativos no início do mês (ativos hoje + cancelados no mês).
                  Contratos que começaram e terminaram dentro do mês não entram na conta.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Financeiro por mês */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Financeiro por mês — últimos 6 meses</CardTitle>
              <CardDescription>Recebido (por data de pagamento) x previsto (por vencimento)</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => exportarSecao("financeiro_por_mes", financeiroPorMes.map((r) => ({
              Mês: r.mes, Recebido: r.recebido, Previsto: r.previsto,
            })))}>
              <Download className="mr-1 h-3 w-3" /> Exportar
            </Button>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr><th className="px-2 py-2">Mês</th><th className="px-2 py-2 text-right">Previsto</th><th className="px-2 py-2 text-right">Recebido</th></tr>
                </thead>
                <tbody>
                  {financeiroPorMes.map((r) => (
                    <tr key={r.mes} className="border-t border-border">
                      <td className="px-2 py-2 font-medium">{r.mes}</td>
                      <td className="px-2 py-2 text-right text-muted-foreground">{fmtBRL(r.previsto)}</td>
                      <td className="px-2 py-2 text-right font-medium">{fmtBRL(r.recebido)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {/* Financeiro por plano */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Financeiro por plano — {mes}</CardTitle>
              <CardDescription>Recebido e previsto no mês, por plano do contrato</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => exportarSecao("financeiro_por_plano", financeiroPorPlano.map((r) => ({
              Plano: r.plano, Recebido: r.recebido, Previsto: r.previsto,
            })))}>
              <Download className="mr-1 h-3 w-3" /> Exportar
            </Button>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : financeiroPorPlano.length === 0 ? (
              <EmptyState title="Sem lançamentos neste mês." hint="As mensalidades geradas e pagas no mês aparecem aqui." />
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr><th className="px-2 py-2">Plano</th><th className="px-2 py-2 text-right">Previsto</th><th className="px-2 py-2 text-right">Recebido</th></tr>
                </thead>
                <tbody>
                  {financeiroPorPlano.map((r) => (
                    <tr key={r.plano} className="border-t border-border">
                      <td className="px-2 py-2 font-medium">{r.plano}</td>
                      <td className="px-2 py-2 text-right text-muted-foreground">{fmtBRL(r.previsto)}</td>
                      <td className="px-2 py-2 text-right font-medium">{fmtBRL(r.recebido)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Distribuição de Alunos por Faixa</CardTitle></CardHeader>
          <CardContent>
            <div className="h-72">
              {isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={porFaixa}>
                  <CartesianGrid stroke="oklch(0.22 0 0)" strokeDasharray="3 3" />
                  <XAxis dataKey="faixa" stroke="oklch(0.65 0 0)" fontSize={12} />
                  <YAxis stroke="oklch(0.65 0 0)" fontSize={12} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: "oklch(0.11 0 0)", border: "1px solid oklch(0.22 0 0)", borderRadius: 8 }} />
                  <Bar dataKey="qtd" name="Alunos" radius={[6, 6, 0, 0]}>
                    {porFaixa.map((entry) => <Cell key={entry.faixa} fill={corFaixa(entry.faixa)} />)}
                  </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <ExportacaoNotasFiscais />
      </div>
    </div>
  );
}

function Kpi({ title, value, loading, hint }: { title: string; value: string; loading?: boolean; hint?: string }) {
  return (
    <Card><CardContent className="p-6">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{title}</p>
      {loading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{value}</p>}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </CardContent></Card>
  );
}

function formatarDataSegura(dataIso?: string | null) {
  if (!dataIso) return "";
  const d = dataIso.slice(0, 10);
  const [ano, mes, dia] = d.split("-");
  if (!ano || !mes || !dia) return dataIso;
  return `${dia}/${mes}/${ano}`;
}

function ExportacaoNotasFiscais() {
  // Período padrão = mês atual (Fase 1: nunca abrir com datas vazias).
  const hoje = new Date();
  const inicioMesPadrao = new Date(hoje.getFullYear(), hoje.getMonth(), 1).toISOString().slice(0, 10);
  const fimMesPadrao = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).toISOString().slice(0, 10);
  const [dataInicio, setDataInicio] = useState(inicioMesPadrao);
  const [dataFim, setDataFim] = useState(fimMesPadrao);
  const [filtroData, setFiltroData] = useState<"qualquer" | "vencimento" | "pagamento">("qualquer");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "pago" | "pendente">("todos");
  const [loading, setLoading] = useState(false);

  const handleExport = async () => {
    if (!dataInicio || !dataFim) {
      toast.error("Informe a data inicial e final para gerar o relatório.");
      return;
    }
    
    setLoading(true);
    try {
      let query = supabase
        .from("transacoes")
        .select(`
          id,
          valor,
          status,
          data_vencimento,
          data_pagamento,
          created_at,
          forma_pagamento,
          descricao,
          categoria,
          aluno:alunos(
            nome, 
            cpf, 
            email, 
            telefone, 
            endereco_rua, 
            endereco_numero, 
            endereco_bairro, 
            endereco_cidade, 
            endereco_uf, 
            endereco_cep,
            responsaveis(nome, cpf, email, telefone)
          ),
          contrato:contratos(
            planos(nome)
          )
        `)
        .eq("tipo", "receita")
        .order("data_vencimento", { ascending: true });

      if (filtroStatus !== "todos") {
        query = query.eq("status", filtroStatus);
      }

      const { data: rows, error } = await query;

      if (error) throw error;

      const data = (rows ?? []).filter((t: any) => {
        const dtVenc = t.data_vencimento ? String(t.data_vencimento).slice(0, 10) : "";
        const dtPag = t.data_pagamento ? String(t.data_pagamento).slice(0, 10) : "";
        const dtCriacao = t.created_at ? String(t.created_at).slice(0, 10) : "";

        const noPeriodoVenc = dtVenc >= dataInicio && dtVenc <= dataFim;
        const noPeriodoPag = Boolean(dtPag) && dtPag >= dataInicio && dtPag <= dataFim;
        const noPeriodoCriacao = Boolean(dtCriacao) && dtCriacao >= dataInicio && dtCriacao <= dataFim;

        if (filtroData === "vencimento") return noPeriodoVenc;
        if (filtroData === "pagamento") return noPeriodoPag;
        return noPeriodoVenc || noPeriodoPag || noPeriodoCriacao;
      });

      if (!data || data.length === 0) {
        toast.info("Nenhum lançamento encontrado neste período para os filtros selecionados.");
        setLoading(false);
        return;
      }

      const relatorio = data.map((t: any) => {
        const aluno = Array.isArray(t.aluno) ? t.aluno[0] : t.aluno;
        const responsavel = aluno?.responsaveis ? (Array.isArray(aluno.responsaveis) ? aluno.responsaveis[0] : aluno.responsaveis) : null;
        
        // Define tomador com fallback para responsável financeiro
        const tomadorNome = responsavel?.nome || aluno?.nome || "N/I";
        const tomadorCPF = responsavel?.cpf || aluno?.cpf || "N/I";
        const tomadorEmail = responsavel?.email || aluno?.email || "";
        const tomadorTelefone = responsavel?.telefone || aluno?.telefone || "";

        // Tenta buscar o nome do plano se houver contrato
        const contrato = Array.isArray(t.contrato) ? t.contrato[0] : t.contrato;
        const plano = contrato?.planos ? (Array.isArray(contrato.planos) ? contrato.planos[0] : contrato.planos) : null;
        const descricaoServico = t.descricao || (plano?.nome ? `Plano ${plano.nome}` : t.categoria);

        return {
          "ID Transação": t.id,
          "Status": t.status === "pago" ? "Pago" : "Pendente",
          "Data Vencimento": formatarDataSegura(t.data_vencimento),
          "Data Pagamento": formatarDataSegura(t.data_pagamento),
          "Valor": Number(t.valor),
          "Forma Pagamento": t.forma_pagamento || "",
          "Descrição Serviço": descricaoServico,
          "Nome Tomador": tomadorNome,
          "CPF Tomador": tomadorCPF,
          "CEP": aluno?.endereco_cep || "",
          "Rua": aluno?.endereco_rua || "",
          "Número": aluno?.endereco_numero || "",
          "Bairro": aluno?.endereco_bairro || "",
          "Cidade": aluno?.endereco_cidade || "",
          "UF": aluno?.endereco_uf || "",
          "Email Tomador": tomadorEmail,
          "Telefone Tomador": tomadorTelefone
        };
      });

      const XLSX = await import("xlsx");
      const worksheet = XLSX.utils.json_to_sheet(relatorio);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Pagamentos");
      
      const fileName = `NFS-e_${format(new Date(), "yyyyMMdd_HHmmss")}.xlsx`;
      XLSX.writeFile(workbook, fileName);
      toast.success(`Relatório gerado com sucesso (${relatorio.length} lançamento${relatorio.length > 1 ? "s" : ""})!`);
    } catch (err: any) {
      console.error(err);
      toast.error("Erro ao gerar relatório: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSpreadsheet className="size-5 text-primary" />
          Exportação para NFS-e
        </CardTitle>
        <CardDescription>Gere um relatório Excel com os dados dos lançamentos e dos tomadores para a contabilidade emitir as notas fiscais.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dt-inicio">Data Inicial</Label>
              <Input 
                id="dt-inicio" 
                type="date" 
                value={dataInicio} 
                onChange={e => setDataInicio(e.target.value)} 
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dt-fim">Data Final</Label>
              <Input 
                id="dt-fim" 
                type="date" 
                value={dataFim} 
                onChange={e => setDataFim(e.target.value)} 
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Considerar data de</Label>
              <Select value={filtroData} onValueChange={(v) => setFiltroData(v as typeof filtroData)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="qualquer">Vencimento, Pagamento ou Lançamento</SelectItem>
                  <SelectItem value="vencimento">Data de Vencimento</SelectItem>
                  <SelectItem value="pagamento">Data de Pagamento</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status do Lançamento</Label>
              <Select value={filtroStatus} onValueChange={(v) => setFiltroStatus(v as typeof filtroStatus)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos (Pagos e Pendentes)</SelectItem>
                  <SelectItem value="pago">Somente Pagos</SelectItem>
                  <SelectItem value="pendente">Somente Pendentes</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          
          <Button 
            className="w-full gap-2" 
            onClick={handleExport}
            disabled={loading}
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {loading ? "Gerando..." : "Baixar Relatório (Excel)"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
