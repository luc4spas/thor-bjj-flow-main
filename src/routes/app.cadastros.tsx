/**
 * Cadastros por link — painel interno (Fase 4).
 * Lista dos cadastros recebidos pela página pública /cadastro, com o
 * termo assinado. A recepção confere e aprova ou recusa:
 *
 * Aprovar = abre o formulário de aluno já preenchido com os dados do
 * cadastro (nome, nascimento, telefone, e-mail — o AlunoFormDialog só
 * aceita esses campos como pré-preenchimento; CPF, faixa e responsável
 * devem ser conferidos no formulário antes de salvar). Ao salvar o
 * aluno, o cadastro é marcado como aprovado, vinculado ao aluno, e o
 * termo assinado é copiado para termo_assinaturas, onde aparece na
 * ficha do aluno (aba Termo).
 *
 * Recusar = marca como recusado com o motivo registrado.
 * O termo pode ser visto/impresso a qualquer momento (TermoDialog).
 */

import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useAuth } from "@/lib/auth-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlunoFormDialog } from "@/components/aluno-form-dialog";
import { TermoDialog, type TermoAssinado } from "@/components/termo-dialog";
import { fmtDate, fmtTelefone } from "@/lib/format";
import { dbFase4, idadeEm } from "@/lib/portal";
import { TableSkeletonRows, EmptyState } from "@/components/ui-states";
import { PaginationBar, usePagination } from "@/components/pagination-bar";
import { FileText, Search, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/cadastros")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Cadastros />
    </ProtectedRoute>
  ),
});

type StatusCad = "pendente" | "aprovado" | "recusado";

interface Cadastro {
  id: string;
  nome: string;
  cpf: string | null;
  telefone: string;
  email: string | null;
  data_nascimento: string | null;
  faixa: string | null;
  responsavel_nome: string | null;
  responsavel_cpf: string | null;
  responsavel_telefone: string | null;
  responsavel_email: string | null;
  termo_texto: string;
  termo_versao: string;
  termo_aceito: boolean;
  assinatura_nome: string;
  data_assinatura: string;
  status: StatusCad;
  id_aluno: string | null;
  observacao_recusa: string | null;
  created_at: string;
}

const STATUS_LABEL: Record<StatusCad, string> = {
  pendente: "Pendente",
  aprovado: "Aprovado",
  recusado: "Recusado",
};

function Cadastros() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [busca, setBusca] = useState("");
  const [statusF, setStatusF] = useState<"todos" | StatusCad>("pendente");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [aprovando, setAprovando] = useState<Cadastro | null>(null);
  const [formAberto, setFormAberto] = useState(false);
  const [recusando, setRecusando] = useState<Cadastro | null>(null);
  const [motivoRecusa, setMotivoRecusa] = useState("");
  const [termoAberto, setTermoAberto] = useState<TermoAssinado | null>(null);

  const { data: lista, isLoading } = useQuery({
    queryKey: ["cadastros-pendentes"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("cadastros_pendentes")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as Cadastro[];
    },
  });

  const filtrados = (lista ?? []).filter((c) => {
    if (statusF !== "todos" && c.status !== statusF) return false;
    if (!busca.trim()) return true;
    const q = busca.trim().toLowerCase();
    return (
      c.nome.toLowerCase().includes(q) ||
      c.telefone.replace(/\D/g, "").includes(q.replace(/\D/g, "")) ||
      (c.email ?? "").toLowerCase().includes(q)
    );
  });
  const pag = usePagination(filtrados, page, pageSize);
  const pendentes = (lista ?? []).filter((c) => c.status === "pendente").length;

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["cadastros-pendentes"] });
    qc.invalidateQueries({ queryKey: ["alunos-list"] });
  }

  /** Chamado quando o AlunoFormDialog salva o aluno criado a partir do cadastro. */
  async function aposAprovar(alunoId?: string) {
    if (!aprovando) return;
    const cadastro = aprovando;
    setFormAberto(false);
    setAprovando(null);
    if (!alunoId) {
      toast.error("Aluno não foi criado — o cadastro continua pendente");
      return;
    }
    try {
      const { error: et } = await dbFase4.from("termo_assinaturas").insert({
        id_aluno: alunoId,
        id_cadastro: cadastro.id,
        texto_termo: cadastro.termo_texto,
        termo_versao: cadastro.termo_versao,
        assinatura_nome: cadastro.assinatura_nome,
        data_assinatura: cadastro.data_assinatura,
      });
      if (et) throw new Error(et.message);

      const { error: eu } = await dbFase4
        .from("cadastros_pendentes")
        .update({
          status: "aprovado",
          id_aluno: alunoId,
          analisado_por: user?.id ?? null,
          analisado_em: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", cadastro.id);
      if (eu) throw new Error(eu.message);

      toast.success(`Cadastro de ${cadastro.nome} aprovado — aluno criado com o termo assinado na ficha`);
      invalidate();
    } catch (e) {
      toast.error(`Aluno criado, mas o cadastro não foi marcado como aprovado: ${(e as Error).message}. Marque manualmente na ficha do aluno.`);
      invalidate();
    }
  }

  async function confirmarRecusa() {
    if (!recusando) return;
    const { error } = await dbFase4
      .from("cadastros_pendentes")
      .update({
        status: "recusado",
        observacao_recusa: motivoRecusa.trim() || null,
        analisado_por: user?.id ?? null,
        analisado_em: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", recusando.id);
    if (error) toast.error(error.message);
    else {
      toast.success("Cadastro recusado");
      invalidate();
    }
    setRecusando(null);
    setMotivoRecusa("");
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold">Cadastros por link</h1>
        <p className="text-sm text-muted-foreground">
          Cadastros recebidos pela página pública <span className="font-mono">/cadastro</span>, com o termo de
          responsabilidade assinado. Confira os dados e aprove para criar o aluno — ou recuse com o motivo.
          {pendentes > 0 && (
            <> <strong className="text-primary">{pendentes} pendente(s)</strong> aguardando conferência.</>
          )}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Buscar por nome, telefone ou e-mail…" value={busca} onChange={(e) => { setBusca(e.target.value); setPage(1); }} />
        </div>
        <Select value={statusF} onValueChange={(v) => { setStatusF(v as "todos" | StatusCad); setPage(1); }}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os status</SelectItem>
            <SelectItem value="pendente">Pendentes</SelectItem>
            <SelectItem value="aprovado">Aprovados</SelectItem>
            <SelectItem value="recusado">Recusados</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Nome</th>
              <th className="px-4 py-3">Contato</th>
              <th className="px-4 py-3">Idade / Faixa</th>
              <th className="px-4 py-3">Termo assinado</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 w-56"></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <TableSkeletonRows rows={5} cols={6} />}
            {!isLoading && pag.pageItems.length === 0 && (
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    title="Nenhum cadastro encontrado."
                    hint="Os cadastros feitos pelo link público /cadastro aparecem aqui. Compartilhe o link no Instagram ou no WhatsApp da academia."
                  />
                </td>
              </tr>
            )}
            {pag.pageItems.map((c) => {
              const idade = idadeEm(c.data_nascimento);
              return (
                <tr key={c.id} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{c.nome}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtDate(c.created_at)}
                      {c.responsavel_nome ? ` · Resp.: ${c.responsavel_nome}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div>{fmtTelefone(c.telefone)}</div>
                    <div className="text-xs text-muted-foreground">{c.email ?? "—"}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    {idade !== null ? `${idade} anos` : "—"}
                    {c.faixa ? ` · Faixa ${c.faixa}` : " · sem faixa"}
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      className="inline-flex items-center gap-1 text-primary underline"
                      onClick={() =>
                        setTermoAberto({
                          alunoNome: c.nome,
                          textoTermo: c.termo_texto,
                          termoVersao: c.termo_versao,
                          assinaturaNome: c.assinatura_nome,
                          dataAssinatura: c.data_assinatura,
                        })
                      }
                      title="Ver o termo assinado"
                    >
                      <FileText className="h-3 w-3" /> {fmtDate(c.data_assinatura)}
                    </button>
                    <div className="text-xs text-muted-foreground">{c.assinatura_nome}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={[
                      "rounded-full px-2 py-0.5 text-xs",
                      c.status === "aprovado" ? "bg-success/15 text-success" :
                      c.status === "recusado" ? "bg-primary/15 text-primary" :
                      "bg-warning/15 text-warning",
                    ].join(" ")}>
                      {STATUS_LABEL[c.status]}
                    </span>
                    {c.status === "recusado" && c.observacao_recusa && (
                      <div className="mt-1 max-w-48 text-xs text-muted-foreground">{c.observacao_recusa}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {c.status === "pendente" && (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" onClick={() => { setAprovando(c); setFormAberto(true); }} title="Conferir os dados e criar o aluno">
                          <UserPlus className="mr-1 h-3 w-3" /> Aprovar
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setRecusando(c)} title="Recusar este cadastro">
                          <X className="mr-1 h-3 w-3" /> Recusar
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      <PaginationBar
        page={pag.page} totalPages={pag.totalPages} total={pag.total}
        from={pag.from} to={pag.to} pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
      />

      <p className="text-xs text-muted-foreground">
        Ao aprovar, o formulário de aluno abre já preenchido com nome, nascimento, telefone e e-mail do cadastro.
        Confira CPF, faixa e responsável no formulário antes de salvar — esses campos precisam de conferência
        manual. O termo assinado fica guardado na ficha do aluno (aba Termo).
      </p>

      <Dialog open={!!recusando} onOpenChange={(v) => { if (!v) { setRecusando(null); setMotivoRecusa(""); } }}>
        <DialogContent className="max-h-[90vh] w-[95vw] max-w-md overflow-y-auto">
          <DialogHeader><DialogTitle>Recusar cadastro — {recusando?.nome}</DialogTitle></DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-xs">Motivo da recusa (opcional, fica registrado)</Label>
            <Textarea rows={3} value={motivoRecusa} onChange={(e) => setMotivoRecusa(e.target.value)} placeholder="Ex.: dados incompletos, menor sem responsável, duplicado…" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setRecusando(null); setMotivoRecusa(""); }}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmarRecusa}>Recusar cadastro</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlunoFormDialog
        open={formAberto}
        onOpenChange={(v) => { setFormAberto(v); if (!v) setAprovando(null); }}
        onSaved={aposAprovar}
        prefill={aprovando ? {
          nome: aprovando.nome,
          data_nascimento: aprovando.data_nascimento,
          telefone: aprovando.telefone,
          email: aprovando.email,
        } : null}
      />

      <TermoDialog
        open={!!termoAberto}
        onOpenChange={(v) => { if (!v) setTermoAberto(null); }}
        termo={termoAberto}
      />
    </div>
  );
}
