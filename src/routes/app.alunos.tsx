import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Search, MoreHorizontal, Pencil, Trash2, ArrowRightLeft, Camera, X } from "lucide-react";
import { useState } from "react";
import { fmtDate, fmtTelefone } from "@/lib/format";
import { Label } from "@/components/ui/label";
import { TableSkeletonRows, EmptyState } from "@/components/ui-states";
import { AlunoFormDialog, type AlunoEditPayload } from "@/components/aluno-form-dialog";
import { AlunoFichaDialog } from "@/components/aluno-ficha-dialog";
import { FaixaBelt } from "@/components/faixa-belt";
import { CatracaFacialDialog } from "@/components/catraca-facial-dialog";
import { TrocarPlanoDialog } from "@/components/trocar-plano-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { PaginationBar, usePagination } from "@/components/pagination-bar";

export const Route = createFileRoute("/app/alunos")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin", "instructor"]}>
      <Alunos />
    </ProtectedRoute>
  ),
});

interface AlunoRow extends AlunoEditPayload {
  matricula?: number | null;
  foto_url?: string | null;
  status_pagamento: "ok" | "atrasado" | "neutro";
  dependentes: string[];
  titularNome: string | null;
}

function Alunos() {
  const qc = useQueryClient();
  const { role } = useAuth();
  const canManage = role === "owner" || role === "admin";

  const [openForm, setOpenForm] = useState(false);
  const [editing, setEditing] = useState<AlunoEditPayload | null>(null);
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AlunoRow | null>(null);
  const [trocarPlano, setTrocarPlano] = useState<AlunoRow | null>(null);
  const [facialAluno, setFacialAluno] = useState<AlunoRow | null>(null);
  const [filter, setFilter] = useState("");
  const [faixaF, setFaixaF] = useState<string>("todas");
  const [statusF, setStatusF] = useState<"todos" | "ok" | "atrasado" | "neutro">("todos");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [fotosComErro, setFotosComErro] = useState<Set<string>>(new Set());

  const { data: alunos, isLoading } = useQuery({
    queryKey: ["alunos-list"],
    queryFn: async (): Promise<AlunoRow[]> => {
      const { data: alunosData, error } = await supabase
        .from("alunos")
        .select("id,nome,faixa,graus,matricula,data_nascimento,telefone,email,cpf,id_responsavel,observacoes,endereco_rua,endereco_numero,endereco_bairro,endereco_cidade,endereco_cep,endereco_uf,titular_id,foto_url")
        .order("nome");
      if (error) throw error;

      const { data: transData } = await supabase
        .from("transacoes")
        .select("id_aluno,status,data_vencimento,tipo");

      // mapa de titular -> lista de dependentes
      const depMap = new Map<string, string[]>();
      const nomeById = new Map<string, string>();
      (alunosData ?? []).forEach((a) => nomeById.set(a.id, a.nome));
      (alunosData ?? []).forEach((a) => {
        if (a.titular_id) {
          const arr = depMap.get(a.titular_id) ?? [];
          arr.push(a.nome);
          depMap.set(a.titular_id, arr);
        }
      });

      const today = new Date().toISOString().slice(0, 10);
      return (alunosData ?? []).map((a) => {
        const ts = (transData ?? []).filter((t) => t.id_aluno === a.id && t.tipo === "receita");
        let status: AlunoRow["status_pagamento"] = "neutro";
        if (transData) {
          const atrasado = ts.some((t) => t.status === "pendente" && t.data_vencimento < today);
          status = atrasado ? "atrasado" : "ok";
        }
        const dependentes = depMap.get(a.id) ?? [];
        const titularNome = a.titular_id ? nomeById.get(a.titular_id) ?? null : null;
        return { ...a, status_pagamento: status, dependentes, titularNome };
      });
    },
  });

  const filtrosAtivos = filter !== "" || faixaF !== "todas" || statusF !== "todos";
  function limparFiltros() {
    setFilter(""); setFaixaF("todas"); setStatusF("todos"); setPage(1);
  }

  const filtered = (alunos ?? []).filter((a) => {
    if (filter) {
      const q = filter.toLowerCase();
      const tel = (a.telefone ?? "").replace(/\D/g, "");
      const qTel = q.replace(/\D/g, "");
      const porNome = a.nome.toLowerCase().includes(q);
      const porTel = qTel !== "" && tel.includes(qTel);
      const porMatricula = String(a.matricula ?? "").toLowerCase().includes(q);
      if (!porNome && !porTel && !porMatricula) return false;
    }
    if (faixaF !== "todas" && a.faixa !== faixaF) return false;
    if (statusF !== "todos" && a.status_pagamento !== statusF) return false;
    return true;
  });
  const faixasDisponiveis = Array.from(new Set((alunos ?? []).map((a) => a.faixa))).sort();
  const pag = usePagination(filtered, page, pageSize);

  async function handleDelete() {
    if (!deleting) return;
    // Limpar dependências (não há FK cascade)
    await supabase.from("transacoes").delete().eq("id_aluno", deleting.id);
    await supabase.from("contratos").delete().eq("id_aluno", deleting.id);
    const { error } = await supabase.from("alunos").delete().eq("id", deleting.id);
    if (error) toast.error(error.message);
    else {
      toast.success("Aluno removido");
      qc.invalidateQueries({ queryKey: ["alunos-list"] });
      qc.invalidateQueries({ queryKey: ["transacoes"] });
      qc.invalidateQueries({ queryKey: ["dashboard-financeiro"] });
    }
    setDeleting(null);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">Alunos</h1>
          <p className="text-sm text-muted-foreground">Cadastro e acompanhamento dos atletas</p>
        </div>
        {canManage && (
          <Button onClick={() => { setEditing(null); setOpenForm(true); }}>
            <Plus className="mr-2 h-4 w-4" /> Novo Aluno
          </Button>
        )}
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
        <div className="relative space-y-1.5 md:col-span-2">
          <Label className="text-xs">Buscar aluno</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar por nome, telefone ou matrícula…"
              value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Faixa</Label>
          <Select value={faixaF} onValueChange={(v) => { setFaixaF(v); setPage(1); }}>
            <SelectTrigger><SelectValue placeholder="Faixa" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas as faixas</SelectItem>
              {faixasDisponiveis.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Situação de pagamento</Label>
          <Select value={statusF} onValueChange={(v) => { setStatusF(v as typeof statusF); setPage(1); }}>
            <SelectTrigger><SelectValue placeholder="Situação de pagamento" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos (em dia, atrasados e sem dados)</SelectItem>
              <SelectItem value="ok">Em dia</SelectItem>
              <SelectItem value="atrasado">Atrasados</SelectItem>
              <SelectItem value="neutro">Sem dados</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {filtrosAtivos && (
        <div>
          <Button variant="ghost" size="sm" onClick={limparFiltros}>
            <X className="mr-1 h-3 w-3" /> Limpar filtros
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Nome</th>
              <th className="px-4 py-3">Faixa</th>
              <th className="px-4 py-3">Nascimento</th>
              <th className="px-4 py-3">Telefone</th>
              <th className="px-4 py-3 w-12"></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <TableSkeletonRows rows={8} cols={6} />}
            {!isLoading && pag.pageItems.length === 0 && (
              <tr><td colSpan={6}>
                <EmptyState
                  title="Nenhum aluno encontrado."
                  hint={filtrosAtivos ? "Ajuste ou limpe os filtros para ver mais alunos." : "Cadastre o primeiro aluno com o botão “Novo Aluno”."}
                  action={filtrosAtivos ? (
                    <Button variant="outline" size="sm" onClick={limparFiltros}>
                      <X className="mr-1 h-3 w-3" /> Limpar filtros
                    </Button>
                  ) : undefined}
                />
              </td></tr>
            )}
            {pag.pageItems.map((a) => (
              <tr
                key={a.id}
                className="cursor-pointer border-t border-border hover:bg-muted/30"
                onClick={() => setFichaId(a.id)}
                title="Clique para abrir a ficha do aluno"
              >
                <td className="px-4 py-3"><StatusBadge status={a.status_pagamento} /></td>
                <td className="px-4 py-3 font-medium">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {a.foto_url && !fotosComErro.has(a.id) ? (
                      <img
                        src={a.foto_url}
                        alt=""
                        className="h-8 w-8 shrink-0 rounded-full object-cover"
                        onError={() => setFotosComErro((s) => new Set(s).add(a.id))}
                      />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                        {a.nome.split(" ").map((p) => p[0]).slice(0, 2).join("")}
                      </span>
                    )}
                    <span>{a.nome}</span>
                    {a.dependentes.length > 0 && (
                      <span
                        className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary"
                        title={`Dependentes: ${a.dependentes.join(", ")}`}
                      >
                        Titular · {a.dependentes.length}
                      </span>
                    )}
                    {a.titularNome && (
                      <span
                        className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                        title={`Titular: ${a.titularNome}`}
                      >
                        Dep. de {a.titularNome}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3"><FaixaBelt faixa={a.faixa} graus={a.graus} /></td>
                <td className="px-4 py-3">{fmtDate(a.data_nascimento)}</td>
                <td className="px-4 py-3 text-muted-foreground">{fmtTelefone(a.telefone)}</td>
                <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                  {canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Mais ações" aria-label={`Mais ações de ${a.nome}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => { setEditing(a); setOpenForm(true); }}>
                          <Pencil className="mr-2 h-4 w-4" /> Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setFacialAluno(a)}>
                          <Camera className="mr-2 h-4 w-4" /> Cadastrar Facial
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setTrocarPlano(a)}>
                          <ArrowRightLeft className="mr-2 h-4 w-4" /> Trocar Plano
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive" onClick={() => setDeleting(a)}>
                          <Trash2 className="mr-2 h-4 w-4" /> Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <PaginationBar
          page={pag.page} totalPages={pag.totalPages} total={pag.total}
          from={pag.from} to={pag.to} pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
        />
      </div>

      <AlunoFichaDialog
        alunoId={fichaId}
        open={!!fichaId}
        onOpenChange={(v) => { if (!v) setFichaId(null); }}
      />
      <AlunoFormDialog
        open={openForm}
        onOpenChange={(v) => { setOpenForm(v); if (!v) setEditing(null); }}
        aluno={editing}
        onSaved={() => qc.invalidateQueries({ queryKey: ["alunos-list"] })}
      />
      <TrocarPlanoDialog
        open={!!trocarPlano}
        onOpenChange={(v) => { if (!v) setTrocarPlano(null); }}
        alunoId={trocarPlano?.id ?? null}
        alunoNome={trocarPlano?.nome}
        onSaved={() => {
          qc.invalidateQueries({ queryKey: ["alunos-list"] });
          qc.invalidateQueries({ queryKey: ["transacoes"] });
          qc.invalidateQueries({ queryKey: ["dashboard-financeiro"] });
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(v) => { if (!v) setDeleting(null); }}
        title="Excluir aluno"
        description={`Excluir "${deleting?.nome}" removerá também contratos e parcelas vinculadas. Confirmar?`}
        confirmLabel="Excluir"
        onConfirm={handleDelete}
      />
      <CatracaFacialDialog
        open={!!facialAluno}
        onOpenChange={(v) => { if (!v) setFacialAluno(null); }}
        alunoId={facialAluno?.id ?? ""}
        alunoNome={facialAluno?.nome ?? ""}
        alunoCpf={facialAluno?.cpf ?? ""}
        alunoMatricula={facialAluno?.matricula ? String(facialAluno.matricula) : ""}
      />
    </div>
  );
}

/** Status com texto junto ao ponto colorido (Fase 1): cor reforça, texto informa. */
function StatusBadge({ status }: { status: AlunoRow["status_pagamento"] }) {
  const map = {
    ok: { dot: "bg-success", cls: "bg-success/15 text-success", label: "Em dia" },
    atrasado: { dot: "bg-primary", cls: "bg-primary/15 text-primary", label: "Em atraso" },
    neutro: { dot: "bg-muted-foreground/40", cls: "bg-muted text-muted-foreground", label: "Sem dados" },
  } as const;
  const m = map[status];
  return (
    <span className={["inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", m.cls].join(" ")}>
      <span className={["h-2 w-2 rounded-full", m.dot].join(" ")} />
      {m.label}
    </span>
  );
}
