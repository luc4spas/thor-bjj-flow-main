import { createFileRoute, Link } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtBRL, fmtDate } from "@/lib/format";
import { receitaPrevistaMes } from "@/lib/metricas";
import { corFaixa } from "@/lib/faixas";
import { calcularAlertasSumindo } from "@/lib/retencao";
import { RegistrarContatoDialog } from "@/components/registrar-contato-dialog";
import { FaixaBelt } from "@/components/faixa-belt";
import { useState } from "react";
import { KpiSkeleton } from "@/components/ui-states";
import { Skeleton } from "@/components/ui/skeleton";
import { TrendingUp, AlertTriangle, Receipt, Users, UserCheck, UserX, UserPlus, FileSignature, Cake, MessageCircle } from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell,
} from "recharts";

export const Route = createFileRoute("/app/dashboard")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Dashboard />
    </ProtectedRoute>
  ),
});

function Dashboard() {
  const qc = useQueryClient();
  const { data: trans, isLoading: lT } = useQuery({
    queryKey: ["dash-trans"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transacoes")
        .select("tipo,valor,data_vencimento,data_pagamento,status");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: alunos, isLoading: lA } = useQuery({
    queryKey: ["dash-alunos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alunos")
        .select("id,nome,faixa,graus,data_nascimento,telefone,created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: contratos, isLoading: lC } = useQuery({
    queryKey: ["dash-contratos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contratos")
        .select("id,id_aluno,id_plano,status,data_inicio,data_fim,valor_total,renovacao_automatica");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Duração dos planos (para o valor mensal do contrato: valor_total / duracao_meses)
  const { data: planos } = useQuery({
    queryKey: ["dash-planos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("planos").select("id,duracao_meses");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Retenção (Fase 3, item 1): check-ins das últimas 8 semanas + último
  // contato de retenção registrado por aluno.
  const [contatoAluno, setContatoAluno] = useState<{ id: string; nome: string } | null>(null);
  const { data: checkins8s, isLoading: lCk } = useQuery({
    queryKey: ["dash-checkins-8s"],
    queryFn: async () => {
      const de = new Date(Date.now() - 56 * 24 * 3600 * 1000).toISOString();
      const { data, error } = await supabase
        .from("checkins")
        .select("id_aluno,data_hora")
        .gte("data_hora", de)
        .order("data_hora", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: contatosRet, isLoading: lCt } = useQuery({
    queryKey: ["dash-contatos-retencao"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos_retencao")
        .select("id_aluno,canal,created_at")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: experimentaisPendentes, isLoading: lEx } = useQuery({
    queryKey: ["dash-experimentais-pendentes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("aulas_experimentais")
        .select("id,nome,telefone,turma_interesse,dia_preferido,horario_preferido,created_at")
        .eq("status", "pendente")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const today = new Date();
  const startMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const endMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);

  const tList = trans ?? [];
  const aList = alunos ?? [];
  const cList = contratos ?? [];

  // Financeiro — definições em src/lib/metricas.ts (uma fórmula só, em todas as telas).
  // Receita prevista (mês) = soma do valor mensal dos contratos ativos e vigentes.
  // (Antes somava as transações com vencimento no mês, o que gerava R$ 450,00
  // com 98 contratos ativos — valor incompatível com a base.)
  const duracaoByPlano = new Map((planos ?? []).map((p) => [p.id, p.duracao_meses]));
  const receitaPrevista = receitaPrevistaMes(
    cList.map((c) => ({
      valor_total: (c as { valor_total?: number }).valor_total ?? 0,
      duracao_meses: duracaoByPlano.get((c as { id_plano?: string }).id_plano ?? "") ?? 1,
      status: c.status,
      data_fim: c.data_fim,
      // Contrato contínuo conta sempre na receita prevista (ver metricas.ts).
      renovacao_automatica: (c as { renovacao_automatica?: boolean | null }).renovacao_automatica ?? false,
    })),
    endMonth,
  );
  const receitaRecebida = tList
    .filter((t) => t.tipo === "receita" && t.status === "pago" && t.data_pagamento && new Date(t.data_pagamento) >= startMonth && new Date(t.data_pagamento) <= endMonth)
    .reduce((s, t) => s + Number(t.valor), 0);
  const inadimplencia = tList
    .filter((t) => t.tipo === "receita" && t.status === "pendente" && new Date(t.data_vencimento) < today)
    .reduce((s, t) => s + Number(t.valor), 0);
  const contasPagar = tList
    .filter((t) => t.tipo === "despesa" && t.status === "pendente")
    .reduce((s, t) => s + Number(t.valor), 0);

  // Alunos
  const alunosAtivosIds = new Set(
    cList.filter((c) => c.status === "ativo").map((c) => c.id_aluno),
  );
  const totalAlunos = aList.length;
  const ativos = aList.filter((a) => alunosAtivosIds.has(a.id)).length;
  const inativos = totalAlunos - ativos;
  const novosMes = aList.filter((a) => {
    const d = new Date(a.created_at);
    return d >= startMonth && d <= endMonth;
  }).length;
  const contratosAtivos = cList.filter((c) => c.status === "ativo").length;

  // Alerta de aluno sumindo (Fase 3, item 1) — ver src/lib/retencao.ts.
  // Só alunos com contrato ativo; padrão = média semanal das 6 semanas
  // anteriores às últimas 2 semanas.
  const alertasSumindo = calcularAlertasSumindo(
    aList
      .filter((a) => alunosAtivosIds.has(a.id))
      .map((a) => ({ id: a.id, nome: a.nome, telefone: a.telefone, faixa: a.faixa, graus: a.graus })),
    (checkins8s ?? []).map((c) => ({ id_aluno: c.id_aluno, data_hora: c.data_hora })),
    (contatosRet ?? []).map((c) => ({ id_aluno: c.id_aluno, canal: c.canal, created_at: c.created_at })),
  );

  // Aniversariantes dos próximos 7 dias (hoje incluído), sem duplicata.
  const aniversariantes = (() => {
    const hoje0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const comDiff = aList
      .filter((a) => a.data_nascimento)
      .map((a) => {
        const d = new Date(a.data_nascimento!);
        const prox = new Date(today.getFullYear(), d.getMonth(), d.getDate());
        if (prox < hoje0) prox.setFullYear(prox.getFullYear() + 1);
        return { aluno: a, diffDias: Math.round((prox.getTime() - hoje0.getTime()) / 86400000) };
      })
      .filter((x) => x.diffDias >= 0 && x.diffDias <= 7);
    const vistos = new Set<string>();
    return comDiff
      .sort((x, y) => x.diffDias - y.diffDias)
      .filter((x) => (vistos.has(x.aluno.id) ? false : (vistos.add(x.aluno.id), true)))
      .map((x) => x.aluno);
  })();

  // Distribuição por faixa
  const faixaMap: Record<string, number> = {};
  aList.forEach((a) => {
    const f = a.faixa || "Branca";
    faixaMap[f] = (faixaMap[f] ?? 0) + 1;
  });
  // Distribuição por faixa — cores oficiais em src/lib/faixas.ts (Fase 2).
  // Uma cor por faixa, igual em Dashboard, Relatórios e ficha do aluno.
  const faixaData = Object.entries(faixaMap).map(([faixa, qtd]) => ({
    faixa, qtd, fill: corFaixa(faixa),
  }));

  // Fluxo 6 meses
  const chart = Array.from({ length: 6 }).map((_, idx) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (5 - idx), 1);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const inMonth = tList.filter((t) => {
      const dt = new Date(t.data_vencimento);
      return dt >= d && dt <= end;
    });
    return {
      mes: d.toLocaleDateString("pt-BR", { month: "short" }),
      receita: inMonth.filter((t) => t.tipo === "receita").reduce((s, t) => s + Number(t.valor), 0),
      despesa: inMonth.filter((t) => t.tipo === "despesa").reduce((s, t) => s + Number(t.valor), 0),
    };
  });

  const isLoading = lT || lA || lC || lCk || lCt || lEx;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold sm:text-2xl">Dashboard Geral</h1>
        <p className="text-sm text-muted-foreground">Visão geral da academia</p>
      </header>

      {/* Alunos */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Alunos</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <KpiCard title="Total de Alunos" value={String(totalAlunos)} icon={<Users className="h-5 w-5" />} tone="info" loading={isLoading} />
          <KpiCard title="Alunos Ativos" value={String(ativos)} icon={<UserCheck className="h-5 w-5" />} tone="success" loading={isLoading} />
          <KpiCard title="Alunos Inativos" value={String(inativos)} icon={<UserX className="h-5 w-5" />} tone="danger" loading={isLoading} />
          <KpiCard title="Novos no Mês" value={String(novosMes)} icon={<UserPlus className="h-5 w-5" />} tone="info" loading={isLoading} />
        </div>
      </section>

      {/* Financeiro */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Financeiro</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Link to="/app/contratos" className="contents">
            <KpiCard title="Receita Prevista (mês)" value={fmtBRL(receitaPrevista)} icon={<TrendingUp className="h-5 w-5" />} tone="success" loading={isLoading} hint="Soma do valor mensal dos contratos ativos — clique para ver a lista" />
          </Link>
          <KpiCard title="Recebido no Mês" value={fmtBRL(receitaRecebida)} icon={<Receipt className="h-5 w-5" />} tone="info" loading={isLoading} />
          <KpiCard title="Inadimplência" value={fmtBRL(inadimplencia)} icon={<AlertTriangle className="h-5 w-5" />} tone="danger" loading={isLoading} />
          <KpiCard title="Contas a Pagar" value={fmtBRL(contasPagar)} icon={<Receipt className="h-5 w-5" />} tone="warning" loading={isLoading} />
        </div>
      </section>

      {/* Retenção (Fase 3, item 1) + aulas experimentais (item 4) */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Retenção</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserX className="h-4 w-4" /> Alunos sumindo
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-2/3" /></div>
              ) : alertasSumindo.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Ninguém sumiu: todos os alunos com contrato ativo treinaram nas últimas 2 semanas dentro do padrão deles.
                </p>
              ) : (
                <ul className="max-h-64 space-y-3 overflow-y-auto">
                  {alertasSumindo.map((a) => {
                    const tel = (a.telefone ?? "").replace(/\D/g, "");
                    return (
                      <li key={a.id_aluno} className="rounded-md border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{a.nome}</span>
                            <span className="mt-1 block"><FaixaBelt faixa={a.faixa} graus={a.graus} /></span>
                          </span>
                          <span className={[
                            "rounded-full px-2 py-0.5 text-xs font-medium",
                            a.nivel === "sumiu" ? "bg-primary/15 text-primary" : "bg-warning/15 text-warning",
                          ].join(" ")}>
                            {a.nivel === "sumiu" ? "Sumiu" : "Em risco"}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {a.diasSemTreino} dia(s) sem treinar · padrão {a.mediaSemanalBase}x/semana · últimas 2 semanas {a.mediaSemanalRecente}x/semana
                          {a.ultimoAcesso ? ` · último treino ${fmtDate(a.ultimoAcesso.slice(0, 10))}` : ""}
                        </p>
                        {a.ultimoContatoEm && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Último contato: {fmtDate(a.ultimoContatoEm.slice(0, 10))} ({a.ultimoContatoCanal})
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-2">
                          {tel && (
                            <a
                              href={`https://wa.me/55${tel}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md bg-success/15 px-2 py-1 text-xs font-medium text-success hover:bg-success/25"
                              title="Falar com o aluno no WhatsApp"
                            >
                              <MessageCircle className="h-3 w-3" /> WhatsApp
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setContatoAluno({ id: a.id_aluno, nome: a.nome })}
                            className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium hover:bg-muted/70"
                          >
                            Registrar contato
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                Padrão = média semanal das 6 semanas anteriores às últimas 2. “Sumiu” = 10+ dias sem treinar e zero treino nas últimas 2 semanas.
              </p>
            </CardContent>
          </Card>

          <Link to="/app/experimentais" className="block">
            <Card className="h-full transition-colors hover:border-primary/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4" /> Aulas experimentais
                </CardTitle>
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <KpiSkeleton />
                ) : (
                  <>
                    <p className="text-3xl font-bold">{experimentaisPendentes?.length ?? 0}</p>
                    <p className="mt-1 text-sm text-muted-foreground">pedido(s) aguardando aprovação — clique para ver a lista</p>
                    {(experimentaisPendentes ?? []).slice(0, 4).map((e) => (
                      <p key={e.id} className="mt-2 truncate text-sm">
                        {e.nome}
                        <span className="text-muted-foreground">
                          {" "}· {e.turma_interesse}
                          {e.dia_preferido ? ` · ${fmtDate(e.dia_preferido)}` : ""}
                        </span>
                      </p>
                    ))}
                  </>
                )}
              </CardContent>
            </Card>
          </Link>
        </div>
      </section>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Fluxo de Caixa — últimos 6 meses</CardTitle></CardHeader>
          <CardContent>
            <div className="h-72">
              {isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chart}>
                    <defs>
                      <linearGradient id="r" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="oklch(0.65 0.16 145)" stopOpacity={0.6} />
                        <stop offset="100%" stopColor="oklch(0.65 0.16 145)" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="d" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="oklch(0.55 0.22 27)" stopOpacity={0.6} />
                        <stop offset="100%" stopColor="oklch(0.55 0.22 27)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="oklch(0.22 0 0)" strokeDasharray="3 3" />
                    <XAxis dataKey="mes" stroke="oklch(0.65 0 0)" fontSize={12} />
                    <YAxis stroke="oklch(0.65 0 0)" fontSize={12} tickFormatter={(v) => `R$${v}`} />
                    <Tooltip contentStyle={{ background: "oklch(0.11 0 0)", border: "1px solid oklch(0.22 0 0)", borderRadius: 8 }} formatter={(v: number) => fmtBRL(v)} />
                    <Area type="monotone" dataKey="receita" name="Receita" stroke="oklch(0.65 0.16 145)" fill="url(#r)" />
                    <Area type="monotone" dataKey="despesa" name="Despesa" stroke="oklch(0.55 0.22 27)" fill="url(#d)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Distribuição por Faixa</CardTitle></CardHeader>
          <CardContent>
            <div className="h-72">
              {isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : faixaData.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum aluno cadastrado.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={faixaData} layout="vertical" margin={{ left: 12 }}>
                    <CartesianGrid stroke="oklch(0.22 0 0)" strokeDasharray="3 3" />
                    <XAxis type="number" stroke="oklch(0.65 0 0)" fontSize={12} allowDecimals={false} />
                    <YAxis type="category" dataKey="faixa" stroke="oklch(0.65 0 0)" fontSize={12} width={70} />
                    <Tooltip contentStyle={{ background: "oklch(0.11 0 0)", border: "1px solid oklch(0.22 0 0)", borderRadius: 8 }} />
                    <Bar dataKey="qtd" name="Alunos" radius={[0, 4, 4, 0]}>
                      {faixaData.map((entry, i) => (
                        <Cell key={i} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Link to="/app/contratos" className="block">
          <Card className="transition-colors hover:border-primary/50">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSignature className="h-4 w-4" /> Contratos Ativos
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? <KpiSkeleton /> : <p className="text-3xl font-bold">{contratosAtivos}</p>}
              <p className="text-sm text-muted-foreground mt-1">contratos vigentes na academia — clique para ver a lista</p>
            </CardContent>
          </Card>
        </Link>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cake className="h-4 w-4" /> Aniversariantes — próximos 7 dias
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-2/3" /></div>
            ) : aniversariantes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum aniversariante nos próximos 7 dias.</p>
            ) : (
              <ul className="space-y-2 max-h-48 overflow-y-auto">
                {aniversariantes.map((a) => {
                  const d = new Date(a.data_nascimento!);
                  const tel = (a.telefone ?? "").replace(/\D/g, "");
                  return (
                    <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{a.nome}</span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-muted-foreground">
                          {d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}
                        </span>
                        {tel && (
                          <a
                            href={`https://wa.me/55${tel}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md bg-success/15 px-2 py-1 text-xs font-medium text-success hover:bg-success/25"
                            title="Parabenizar no WhatsApp"
                          >
                            <MessageCircle className="h-3 w-3" /> WhatsApp
                          </a>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <RegistrarContatoDialog
        open={!!contatoAluno}
        onOpenChange={(v) => { if (!v) setContatoAluno(null); }}
        onSaved={() => qc.invalidateQueries({ queryKey: ["dash-contatos-retencao"] })}
        alunoId={contatoAluno?.id ?? null}
        alunoNome={contatoAluno?.nome}
      />
    </div>
  );
}

function KpiCard({ title, value, icon, tone, loading, hint }: { title: string; value: string; icon: React.ReactNode; tone: "success" | "danger" | "warning" | "info"; loading?: boolean; hint?: string }) {
  const colors = {
    success: "text-success bg-success/10",
    danger: "text-primary bg-primary/15",
    warning: "text-warning bg-warning/10",
    info: "text-foreground bg-muted",
  } as const;
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-6">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{title}</p>
          {loading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{value}</p>}
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        <div className={["flex h-12 w-12 shrink-0 items-center justify-center rounded-lg", colors[tone]].join(" ")}>
          {icon}
        </div>
      </CardContent>
    </Card>
  );
}
