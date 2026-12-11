/**
 * Aulas experimentais — painel interno (Fase 3, item 4).
 * Pedidos vindos da página pública /experimental: aprovar, reagendar,
 * lembrar (WhatsApp com mensagem pronta) e converter em aluno — a
 * conversão abre o cadastro do aluno já preenchido com os dados do
 * pedido, sem redigitar nada.
 *
 * Lembrete automático por WhatsApp ainda não existe: ele depende da
 * automação (régua de cobrança, Fase 4). Por enquanto o painel oferece
 * o lembrete em um clique, abrindo o WhatsApp com a mensagem pronta.
 */

import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useState } from "react";
import { toast } from "sonner";
import { Search, X, Check, CalendarClock, MessageCircle, UserPlus, Ban } from "lucide-react";
import { fmtDate, fmtTelefone } from "@/lib/format";
import { TableSkeletonRows, EmptyState, KpiSkeleton } from "@/components/ui-states";
import { PaginationBar, usePagination } from "@/components/pagination-bar";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AlunoFormDialog } from "@/components/aluno-form-dialog";

export const Route = createFileRoute("/app/experimentais")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Experimentais />
    </ProtectedRoute>
  ),
});

type StatusExp = "pendente" | "aprovada" | "reagendada" | "convertida" | "cancelada";

interface Pedido {
  id: string;
  nome: string;
  telefone: string;
  email: string | null;
  data_nascimento: string | null;
  turma_interesse: string;
  dia_preferido: string | null;
  horario_preferido: string | null;
  mensagem: string | null;
  status: StatusExp;
  dia_reagendado: string | null;
  horario_reagendado: string | null;
  id_aluno: string | null;
  created_at: string;
}

const STATUS_LABEL: Record<StatusExp, string> = {
  pendente: "Pendente",
  aprovada: "Aprovada",
  reagendada: "Reagendada",
  convertida: "Convertida",
  cancelada: "Cancelada",
};

const TURNOS = ["Manhã", "Tarde", "Noite"] as const;

function Experimentais() {
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [statusF, setStatusF] = useState<"todos" | StatusExp>("todos");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [reagendando, setReagendando] = useState<Pedido | null>(null);
  const [novoDia, setNovoDia] = useState("");
  const [novoTurno, setNovoTurno] = useState("Noite");
  const [cancelando, setCancelando] = useState<Pedido | null>(null);
  const [convertendo, setConvertendo] = useState<Pedido | null>(null);
  const [formAberto, setFormAberto] = useState(false);

  const { data: pedidos, isLoading } = useQuery({
    queryKey: ["experimentais-list"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("aulas_experimentais")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Pedido[];
    },
  });

  const lista = pedidos ?? [];
  const pendentes = lista.filter((p) => p.status === "pendente").length;
  const aprovadas = lista.filter((p) => p.status === "aprovada" || p.status === "reagendada").length;
  const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
  const convertidasMes = lista.filter((p) => p.status === "convertida" && p.created_at.slice(0, 10) >= inicioMes).length;

  const filtrosAtivos = busca !== "" || statusF !== "todos";
  const filtrados = lista.filter((p) => {
    if (statusF !== "todos" && p.status !== statusF) return false;
    if (busca) {
      const q = busca.toLowerCase();
      if (!`${p.nome} ${p.telefone} ${p.turma_interesse}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });
  const pag = usePagination(filtrados, page, pageSize);

  function invalidar() {
    qc.invalidateQueries({ queryKey: ["experimentais-list"] });
    qc.invalidateQueries({ queryKey: ["dash-experimentais-pendentes"] });
  }

  async function mudarStatus(p: Pedido, status: StatusExp, extra?: Record<string, unknown>) {
    const { error } = await supabase.from("aulas_experimentais").update({ status, ...extra }).eq("id", p.id);
    if (error) toast.error(error.message);
    else { toast.success(`Pedido ${STATUS_LABEL[status].toLowerCase()}`); invalidar(); }
  }

  async function confirmarReagendamento() {
    if (!reagendando) return;
    if (!novoDia) return toast.error("Informe o novo dia");
    const { error } = await supabase.from("aulas_experimentais").update({
      status: "reagendada",
      dia_reagendado: novoDia,
      horario_reagendado: novoTurno,
    }).eq("id", reagendando.id);
    if (error) toast.error(error.message);
    else { toast.success("Aula reagendada"); invalidar(); }
    setReagendando(null);
  }

  async function aposConverter(alunoId?: string) {
    if (!convertendo) return;
    if (!alunoId) {
      // O aluno foi criado, mas o id não voltou: tenta vincular pelo telefone.
      const { data } = await supabase.from("alunos").select("id").eq("telefone", convertendo.telefone).order("created_at", { ascending: false }).limit(1).maybeSingle();
      alunoId = data?.id;
    }
    if (alunoId) {
      const { error } = await supabase.from("aulas_experimentais").update({ status: "convertida", id_aluno: alunoId }).eq("id", convertendo.id);
      if (error) toast.error(error.message);
      else { toast.success("Visitante convertido em aluno!"); invalidar(); }
    }
    setConvertendo(null);
  }

  function mensagemLembrete(p: Pedido) {
    const dia = p.dia_reagendado ?? p.dia_preferido;
    const turno = p.horario_reagendado ?? p.horario_preferido;
    return `Olá, ${p.nome.split(" ")[0]}! Aqui é da Thor BJJ CF. Passando para lembrar da sua aula experimental${dia ? ` no dia ${fmtDate(dia)}` : ""}${turno ? ` (${turno.toLowerCase()})` : ""}. Qualquer coisa, chama a gente aqui. Oss!`;
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold sm:text-2xl">Aulas Experimentais</h1>
        <p className="text-sm text-muted-foreground">Pedidos da página pública — aprove, reagende e converta em aluno</p>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Pendentes</p>
          {isLoading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{pendentes}</p>}
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Aprovadas / reagendadas</p>
          {isLoading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{aprovadas}</p>}
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Convertidas neste mês</p>
          {isLoading ? <KpiSkeleton /> : <p className="mt-1 text-2xl font-bold">{convertidasMes}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
        <div className="space-y-1.5 md:col-span-2">
          <Label className="text-xs">Buscar pedido</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar por nome, telefone ou turma…"
              value={busca} onChange={(e) => { setBusca(e.target.value); setPage(1); }} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Status</Label>
          <Select value={statusF} onValueChange={(v) => { setStatusF(v as typeof statusF); setPage(1); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {(Object.keys(STATUS_LABEL) as StatusExp[]).map((s) => (
                <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end">
          {filtrosAtivos && (
            <Button variant="ghost" size="sm" onClick={() => { setBusca(""); setStatusF("todos"); setPage(1); }}>
              <X className="mr-1 h-3 w-3" /> Limpar filtros
            </Button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Visitante</th>
                <th className="px-4 py-3">Turma</th>
                <th className="px-4 py-3">Dia / turno</th>
                <th className="px-4 py-3">Pedido em</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 w-40"></th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <TableSkeletonRows rows={6} cols={6} />}
              {!isLoading && pag.pageItems.length === 0 && (
                <tr><td colSpan={6}>
                  <EmptyState
                    title="Nenhum pedido encontrado."
                    hint={filtrosAtivos ? "Ajuste ou limpe os filtros." : "Os pedidos da página pública de aula experimental aparecem aqui."}
                  />
                </td></tr>
              )}
              {pag.pageItems.map((p) => {
                const tel = p.telefone.replace(/\D/g, "");
                const dia = p.dia_reagendado ?? p.dia_preferido;
                const turno = p.horario_reagendado ?? p.horario_preferido;
                return (
                  <tr key={p.id} className="border-t border-border hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <span className="block font-medium">{p.nome}</span>
                      <span className="block text-xs text-muted-foreground">{fmtTelefone(p.telefone)}{p.email ? ` · ${p.email}` : ""}</span>
                      {p.mensagem && <span className="mt-1 block max-w-xs truncate text-xs italic text-muted-foreground" title={p.mensagem}>“{p.mensagem}”</span>}
                    </td>
                    <td className="px-4 py-3">{p.turma_interesse}</td>
                    <td className="px-4 py-3">
                      {dia ? fmtDate(dia) : "—"}
                      {turno && <span className="block text-xs text-muted-foreground">{turno}</span>}
                      {p.status === "reagendada" && p.dia_preferido && (
                        <span className="block text-xs text-muted-foreground">era {fmtDate(p.dia_preferido)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{fmtDate(p.created_at.slice(0, 10))}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        p.status === "pendente" ? "bg-warning/15 text-warning"
                        : p.status === "convertida" ? "bg-success/15 text-success"
                        : p.status === "cancelada" ? "bg-muted text-muted-foreground"
                        : "bg-primary/15 text-primary",
                      ].join(" ")}>
                        {STATUS_LABEL[p.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {tel && (
                          <a
                            href={`https://wa.me/55${tel}?text=${encodeURIComponent(mensagemLembrete(p))}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Lembrar no WhatsApp (mensagem pronta)"
                            aria-label={`Lembrar ${p.nome} no WhatsApp`}
                          >
                            <MessageCircle className="h-4 w-4" />
                          </a>
                        )}
                        {(p.status === "pendente" || p.status === "reagendada") && (
                          <Button variant="ghost" size="sm" onClick={() => mudarStatus(p, "aprovada")} title="Aprovar este pedido">
                            <Check className="mr-1 h-3 w-3" /> Aprovar
                          </Button>
                        )}
                        {p.status !== "convertida" && p.status !== "cancelada" && (
                          <Button variant="ghost" size="sm" onClick={() => { setReagendando(p); setNovoDia(p.dia_reagendado ?? p.dia_preferido ?? ""); setNovoTurno(p.horario_reagendado ?? p.horario_preferido ?? "Noite"); }} title="Reagendar para outro dia">
                            <CalendarClock className="mr-1 h-3 w-3" /> Reagendar
                          </Button>
                        )}
                        {p.status !== "convertida" && p.status !== "cancelada" && (
                          <Button variant="outline" size="sm" onClick={() => { setConvertendo(p); setFormAberto(true); }} title="Cadastrar como aluno com os dados do pedido">
                            <UserPlus className="mr-1 h-3 w-3" /> Converter
                          </Button>
                        )}
                        {p.status !== "cancelada" && p.status !== "convertida" && (
                          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelando(p)} title="Cancelar pedido">
                            <Ban className="mr-1 h-3 w-3" />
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

      <p className="text-xs text-muted-foreground">
        Página pública para divulgar: <span className="font-mono">/experimental</span> — compartilhe o link no Instagram e no tráfego pago.
        O lembrete automático por WhatsApp chega com a régua de cobrança (Fase 4); por enquanto, use o botão de WhatsApp com a mensagem pronta.
      </p>

      <Dialog open={!!reagendando} onOpenChange={(v) => { if (!v) setReagendando(null); }}>
        <DialogContent className="w-[95vw] max-w-md">
          <DialogHeader><DialogTitle>Reagendar — {reagendando?.nome}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Novo dia</Label>
              <Input type="date" min={new Date().toISOString().slice(0, 10)} value={novoDia} onChange={(e) => setNovoDia(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Novo turno</Label>
              <Select value={novoTurno} onValueChange={setNovoTurno}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TURNOS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReagendando(null)}>Cancelar</Button>
            <Button onClick={confirmarReagendamento}>Salvar reagendamento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!cancelando}
        onOpenChange={(v) => { if (!v) setCancelando(null); }}
        title="Cancelar pedido"
        description={`Cancelar o pedido de aula experimental de "${cancelando?.nome}"?`}
        confirmLabel="Cancelar pedido"
        onConfirm={() => { if (cancelando) { mudarStatus(cancelando, "cancelada"); setCancelando(null); } }}
      />

      <AlunoFormDialog
        open={formAberto}
        onOpenChange={(v) => { setFormAberto(v); if (!v) setConvertendo(null); }}
        onSaved={aposConverter}
        prefill={convertendo ? {
          nome: convertendo.nome,
          data_nascimento: convertendo.data_nascimento,
          telefone: convertendo.telefone,
          email: convertendo.email,
        } : null}
      />
    </div>
  );
}
