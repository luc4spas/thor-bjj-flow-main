/**
 * Turmas e grade de horários — Thor BJJ Flow (Fase 4, item 7).
 *
 * CRUD de turmas (nome, professor, dias, horários, capacidade, ativa) e,
 * no detalhe da turma, associação de alunos (busca + vínculo/desvínculo).
 * O vínculo é feito aqui — a ficha e o cadastro do aluno NÃO foram
 * alterados (o vínculo por turma_id é gerenciado só nesta tela).
 *
 * Participação e lotação por turma são calculadas pelos alunos VINCULADOS:
 * os checkins não carregam turma, então um aluno que treina em duas
 * turmas só conta na turma do seu vínculo. A limitação está avisada na
 * tela. Excluir uma turma não apaga alunos — só os desvincula.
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
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState, TableSkeletonRows } from "@/components/ui-states";
import { TurmaFormDialog } from "@/components/turma-form-dialog";
import { FaixaBelt } from "@/components/faixa-belt";
import {
  calcularEstatisticaTurma, dbFase4, formatarDias, formatarHorario,
  type Turma,
} from "@/lib/turmas";
import { fmtDate } from "@/lib/format";
import {
  AlertTriangle, ArrowLeft, CalendarDays, Link2, Pencil, Plus, Search,
  Trash2, Unlink, Users,
} from "lucide-react";

export const Route = createFileRoute("/app/turmas")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Turmas />
    </ProtectedRoute>
  ),
});

interface AlunoTurma {
  id: string;
  nome: string;
  faixa: string;
  graus: number;
  turma_id: string | null;
}

function Turmas() {
  const qc = useQueryClient();
  const [turmaSelecionada, setTurmaSelecionada] = useState<Turma | null>(null);
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Turma | null>(null);
  const [excluindo, setExcluindo] = useState<Turma | null>(null);
  const [buscaAluno, setBuscaAluno] = useState("");
  const [mostrarInativas, setMostrarInativas] = useState(false);

  const { data: turmas, isLoading } = useQuery({
    queryKey: ["turmas"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("turmas")
        .select("*")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as Turma[];
    },
  });

  const { data: alunos } = useQuery({
    queryKey: ["alunos-turma"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("alunos")
        .select("id,nome,faixa,graus,turma_id")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as AlunoTurma[];
    },
  });

  // Check-ins dos últimos 30 dias, só para a participação por turma.
  const { data: checkins30d } = useQuery({
    queryKey: ["checkins-turmas-30d"],
    queryFn: async () => {
      const de = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
      const { data, error } = await dbFase4
        .from("checkins")
        .select("id_aluno,data_hora")
        .gte("data_hora", de)
        .limit(10000);
      if (error) throw error;
      return (data ?? []) as { id_aluno: string; data_hora: string }[];
    },
  });

  const turmasVisiveis = useMemo(
    () => (turmas ?? []).filter((t) => mostrarInativas || t.ativa),
    [turmas, mostrarInativas],
  );

  const alunosPorTurma = useMemo(() => {
    const mapa = new Map<string, AlunoTurma[]>();
    for (const a of alunos ?? []) {
      if (!a.turma_id) continue;
      const lista = mapa.get(a.turma_id) ?? [];
      lista.push(a);
      mapa.set(a.turma_id, lista);
    }
    return mapa;
  }, [alunos]);

  const alunosSemTurma = useMemo(
    () => (alunos ?? []).filter((a) => !a.turma_id),
    [alunos],
  );

  const statsPorTurma = useMemo(() => {
    const mapa = new Map<string, ReturnType<typeof calcularEstatisticaTurma>>();
    for (const t of turmas ?? []) {
      mapa.set(
        t.id,
        calcularEstatisticaTurma(t, alunosPorTurma.get(t.id) ?? [], checkins30d ?? []),
      );
    }
    return mapa;
  }, [turmas, alunosPorTurma, checkins30d]);

  function invalidar() {
    qc.invalidateQueries({ queryKey: ["turmas"] });
    qc.invalidateQueries({ queryKey: ["alunos-turma"] });
    qc.invalidateQueries({ queryKey: ["checkins-turmas-30d"] });
  }

  async function confirmarExclusao() {
    if (!excluindo) return;
    const { error } = await dbFase4.from("turmas").delete().eq("id", excluindo.id);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(`Turma "${excluindo.nome}" excluída — os alunos foram desvinculados, não apagados.`);
      if (turmaSelecionada?.id === excluindo.id) setTurmaSelecionada(null);
      invalidar();
    }
    setExcluindo(null);
  }

  async function vincular(alunoId: string, turmaId: string) {
    const { error } = await dbFase4.from("alunos").update({ turma_id: turmaId }).eq("id", alunoId);
    if (error) return toast.error(error.message);
    toast.success("Aluno vinculado à turma");
    invalidar();
  }

  async function desvincular(alunoId: string) {
    const { error } = await dbFase4.from("alunos").update({ turma_id: null }).eq("id", alunoId);
    if (error) return toast.error(error.message);
    toast.success("Aluno desvinculado da turma");
    invalidar();
  }

  // --- Detalhe da turma -------------------------------------------------
  if (turmaSelecionada) {
    const turma = turmaSelecionada;
    const vinculados = alunosPorTurma.get(turma.id) ?? [];
    const stats = statsPorTurma.get(turma.id);
    const busca = buscaAluno.trim().toLowerCase();
    const candidatos = (alunos ?? []).filter(
      (a) =>
        a.turma_id !== turma.id &&
        (busca === "" || a.nome.toLowerCase().includes(busca)),
    );

    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => { setTurmaSelecionada(null); setBuscaAluno(""); }}>
            <ArrowLeft className="mr-1 h-4 w-4" /> Todas as turmas
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold sm:text-2xl">{turma.nome}</h1>
            <p className="text-sm text-muted-foreground">
              {turma.professor ? `Professor(a): ${turma.professor} · ` : ""}
              {formatarDias(turma.dias_semana)} · {formatarHorario(turma)}
            </p>
          </div>
          <Button variant="outline" onClick={() => { setEditando(turma); setFormAberto(true); }}>
            <Pencil className="mr-2 h-4 w-4" /> Editar turma
          </Button>
        </header>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard label="Alunos vinculados" value={stats?.vinculados ?? 0} />
          <StatCard
            label="Lotação"
            value={stats?.lotacao === null ? "—" : `${Math.round((stats?.lotacao ?? 0) * 100)}%`}
            hint={turma.capacidade_maxima ? `de ${turma.capacidade_maxima} vagas` : "sem capacidade cadastrada"}
          />
          <StatCard
            label="Participação (30 dias)"
            value={stats ? `${Math.round(stats.participacao30d * 100)}%` : "—"}
            hint={`${stats?.ativos30d ?? 0} de ${stats?.vinculados ?? 0} vinculados treinaram`}
          />
          <StatCard label="Check-ins (30 dias)" value={stats?.checkins30d ?? 0} hint="dos alunos vinculados" />
        </div>

        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
          <p className="flex items-start gap-2 font-medium">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            Participação calculada pelos alunos vinculados à turma.
          </p>
          <p className="mt-1 pl-6 text-muted-foreground">
            Os checkins da catraca não registram em qual turma o aluno treinou, então a participação
            conta os treinos dos alunos vinculados — um aluno que treina em duas turmas só aparece na
            turma do seu vínculo. Para trocar o vínculo de um aluno, desvincule aqui e vincule na outra turma.
          </p>
        </div>

        <section className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <Users className="h-4 w-4 text-primary" /> Alunos da turma ({vinculados.length})
          </h2>
          {vinculados.length === 0 ? (
            <EmptyState
              title="Nenhum aluno vinculado a esta turma."
              hint="Use a busca abaixo para vincular alunos."
            />
          ) : (
            <div className="overflow-hidden rounded-lg border bg-card">
              <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Aluno</th>
                    <th className="px-4 py-3">Faixa</th>
                    <th className="px-4 py-3 w-12"></th>
                  </tr>
                </thead>
                <tbody>
                  {vinculados.map((a) => (
                    <tr key={a.id} className="border-t border-border hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{a.nome}</td>
                      <td className="px-4 py-3"><FaixaBelt faixa={a.faixa} graus={a.graus} /></td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost" size="sm"
                          title={`Desvincular ${a.nome} da turma ${turma.nome}`}
                          onClick={() => desvincular(a.id)}
                        >
                          <Unlink className="mr-1 h-4 w-4" /> Desvincular
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <Link2 className="h-4 w-4 text-primary" /> Vincular aluno
          </h2>
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Buscar aluno por nome…"
              value={buscaAluno}
              onChange={(e) => setBuscaAluno(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Alunos já vinculados a outra turma podem ser movidos para cá — o vínculo anterior é substituído.
          </p>
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Aluno</th>
                  <th className="px-4 py-3">Faixa</th>
                  <th className="px-4 py-3">Turma atual</th>
                  <th className="px-4 py-3 w-12"></th>
                </tr>
              </thead>
              <tbody>
                {candidatos.length === 0 && (
                  <tr><td colSpan={4}>
                    <EmptyState
                      title={busca ? "Nenhum aluno encontrado com essa busca." : "Todos os alunos já estão nesta turma."}
                      hint={busca ? "Tente outro nome." : ""}
                    />
                  </td></tr>
                )}
                {candidatos.slice(0, 50).map((a) => {
                  const turmaAtual = (turmas ?? []).find((t) => t.id === a.turma_id);
                  return (
                    <tr key={a.id} className="border-t border-border hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{a.nome}</td>
                      <td className="px-4 py-3"><FaixaBelt faixa={a.faixa} graus={a.graus} /></td>
                      <td className="px-4 py-3 text-muted-foreground">{turmaAtual?.nome ?? "Sem turma"}</td>
                      <td className="px-4 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => vincular(a.id, turma.id)}>
                          Vincular
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            {candidatos.length > 50 && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Mostrando 50 de {candidatos.length} — refine a busca para ver os demais.
              </p>
            )}
          </div>
        </section>

        <TurmaFormDialog
          open={formAberto}
          onOpenChange={setFormAberto}
          onSaved={() => { invalidar(); setTurmaSelecionada(null); }}
          turma={editando}
        />
      </div>
    );
  }

  // --- Lista de turmas / grade ------------------------------------------
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">Turmas e grade de horários</h1>
          <p className="text-sm text-muted-foreground">
            Turmas da academia com professor, dias e horários — e a participação de cada uma
          </p>
        </div>
        <Button onClick={() => { setEditando(null); setFormAberto(true); }}>
          <Plus className="mr-2 h-4 w-4" /> Nova turma
        </Button>
      </header>

      <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
        <p className="flex items-start gap-2 font-medium">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          Participação e lotação por turma são calculadas pelos alunos vinculados.
        </p>
        <p className="mt-1 pl-6 text-muted-foreground">
          Os checkins da catraca não registram a turma do treino. A participação (30 dias) conta
          quantos alunos vinculados treinaram; a lotação compara os vinculados com a capacidade
          máxima. {alunosSemTurma.length > 0 && (
            <>Há <strong className="text-foreground">{alunosSemTurma.length} aluno(s) sem turma</strong> — vincule-os no detalhe de cada turma.</>
          )}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <Label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={mostrarInativas}
            onChange={(e) => setMostrarInativas(e.target.checked)}
            className="h-4 w-4 accent-red-600"
          />
          Mostrar turmas inativas
        </Label>
      </div>

      {isLoading && (
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="w-full text-sm"><tbody><TableSkeletonRows rows={5} cols={5} /></tbody></table>
        </div>
      )}

      {!isLoading && turmasVisiveis.length === 0 && (
        <EmptyState
          title="Nenhuma turma cadastrada."
          hint="Crie a primeira turma (Kids, Iniciante, No-Gi, Competição…) e vincule os alunos a ela."
        />
      )}

      {!isLoading && turmasVisiveis.length > 0 && (
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Turma</th>
                  <th className="px-4 py-3">Dias</th>
                  <th className="px-4 py-3">Horário</th>
                  <th className="px-4 py-3">Professor</th>
                  <th className="px-4 py-3">Alunos</th>
                  <th className="px-4 py-3">Lotação</th>
                  <th className="px-4 py-3">Participação 30d</th>
                  <th className="px-4 py-3 w-24"></th>
                </tr>
              </thead>
              <tbody>
                {turmasVisiveis.map((t) => {
                  const stats = statsPorTurma.get(t.id);
                  return (
                    <tr
                      key={t.id}
                      className="cursor-pointer border-t border-border hover:bg-muted/30"
                      onClick={() => setTurmaSelecionada(t)}
                      title={`Ver alunos e vincular — ${t.nome}`}
                    >
                      <td className="px-4 py-3">
                        <span className="font-medium">{t.nome}</span>{" "}
                        {!t.ativa && <Badge variant="secondary">Inativa</Badge>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatarDias(t.dias_semana)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatarHorario(t)}</td>
                      <td className="px-4 py-3">{t.professor ?? "—"}</td>
                      <td className="px-4 py-3 font-bold">{stats?.vinculados ?? 0}</td>
                      <td className="px-4 py-3">
                        {stats?.lotacao === null || stats?.lotacao === undefined
                          ? "—"
                          : `${Math.round(stats.lotacao * 100)}%`}
                      </td>
                      <td className="px-4 py-3">
                        {stats ? `${Math.round(stats.participacao30d * 100)}%` : "—"}
                        <span className="text-muted-foreground"> ({stats?.ativos30d ?? 0}/{stats?.vinculados ?? 0})</span>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost" size="icon" className="h-8 w-8"
                          title={`Editar turma ${t.nome}`}
                          onClick={() => { setEditando(t); setFormAberto(true); }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost" size="icon" className="h-8 w-8"
                          title={`Excluir turma ${t.nome} (os alunos só serão desvinculados)`}
                          onClick={() => setExcluindo(t)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">
            <CalendarDays className="mr-1 inline h-3 w-3" />
            Clique numa turma para ver os alunos vinculados e vincular novos. Última atualização: {fmtDate(new Date().toISOString())}.
          </p>
        </div>
      )}

      <TurmaFormDialog
        open={formAberto}
        onOpenChange={setFormAberto}
        onSaved={invalidar}
        turma={editando}
      />
      <ConfirmDialog
        open={!!excluindo}
        onOpenChange={(v) => { if (!v) setExcluindo(null); }}
        title="Excluir turma"
        description={excluindo ? `Excluir a turma "${excluindo.nome}"? Os alunos vinculados só serão desvinculados — nenhum aluno é apagado.` : ""}
        confirmLabel="Excluir turma"
        onConfirm={confirmarExclusao}
      />
    </div>
  );
}

function StatCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
