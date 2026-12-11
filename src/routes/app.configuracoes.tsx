import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { fmtBRL, fmtDuracaoMeses, duracaoSugeridaPeloNome } from "@/lib/format";
import { Plus, Pencil, Check, X, Search, Users, Ban, Power, Wifi, ShieldCheck, RefreshCw, Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PaginationBar, usePagination } from "@/components/pagination-bar";
import { TableSkeletonRows, EmptyState } from "@/components/ui-states";
import { PAPEIS } from "@/lib/papeis";
import { Link } from "@tanstack/react-router";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/app/configuracoes")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Config />
    </ProtectedRoute>
  ),
});

interface Plano {
  id: string;
  nome: string;
  duracao_meses: number;
  valor_padrao: number;
  tipo: string;
  cobranca: string;
  max_dependentes: number;
  ativo: boolean;
}

const TIPOS_PLANO = [
  { value: "mensal", label: "Mensal" },
  { value: "semestral", label: "Semestral" },
  { value: "anual", label: "Anual" },
  { value: "amigo", label: "Amigo" },
  { value: "familia", label: "Família" },
] as const;

const COBRANCAS_PLANO = [
  { value: "recorrente", label: "Recorrente (todo mês)" },
  { value: "a_vista", label: "À vista (cobrança única)" },
] as const;

function Config() {
  const qc = useQueryClient();

  const { data: planos, isLoading: lPlanos } = useQuery({
    queryKey: ["cfg-planos"],
    queryFn: async () => ((await supabase.from("planos").select("*").order("duracao_meses")).data ?? []) as Plano[],
  });

  // Resumo de usuários por perfil (Fase 2): a seção "Usuários e
  // Permissões" vira um quadro funcional em vez de só um aviso.
  const { data: perfisResumo } = useQuery({
    queryKey: ["cfg-perfis-resumo"],
    queryFn: async () => {
      const { data, error } = await supabase.from("perfis").select("role");
      if (error) throw error;
      const contagem: Record<string, number> = {};
      (data ?? []).forEach((p) => { contagem[p.role] = (contagem[p.role] ?? 0) + 1; });
      return contagem;
    },
  });

  const [nome, setNome] = useState("");
  const [dur, setDur] = useState("1");
  const [valor, setValor] = useState("");
  const [tipo, setTipo] = useState<string>("mensal");
  const [cobranca, setCobranca] = useState<string>("recorrente");
  const [maxDep, setMaxDep] = useState("0");
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [duplicado, setDuplicado] = useState<{ nome: string; motivo: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNome, setEditNome] = useState("");
  const [editDur, setEditDur] = useState("1");
  const [editValor, setEditValor] = useState("");
  const [editTipo, setEditTipo] = useState("mensal");
  const [editCobranca, setEditCobranca] = useState("recorrente");
  const [editMaxDep, setEditMaxDep] = useState("0");
  const [delPlano, setDelPlano] = useState<Plano | null>(null);
  const [busca, setBusca] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Dados da academia (Fase 3, item 6): chave Pix e WhatsApp usados nas
  // mensagens de cobrança (régua, Fase 4) e na página experimental.
  const { data: academia } = useQuery({
    queryKey: ["cfg-academia"],
    queryFn: async () => {
      const { data, error } = await supabase.from("configuracoes_academia").select("*").eq("id", 1).maybeSingle();
      if (error) throw error;
      return data as { nome_academia: string; chave_pix: string | null; whatsapp: string | null } | null;
    },
  });
  const [acadNome, setAcadNome] = useState("");
  const [acadPix, setAcadPix] = useState("");
  const [acadWhats, setAcadWhats] = useState("");
  const [acadEditado, setAcadEditado] = useState(false);
  const [salvandoAcad, setSalvandoAcad] = useState(false);

  // Status da catraca (mesma fonte da tela da Catraca: servidor local na
  // porta 3001 — só responde quando aberto na rede local da academia).
  const [catracaStatus, setCatracaStatus] = useState<{ estado: "desconhecido" | "online" | "offline"; ultimoAcesso?: string | null; erro?: string }>({ estado: "desconhecido" });
  const [testandoCatraca, setTestandoCatraca] = useState(false);

  async function testarCatraca() {
    setTestandoCatraca(true);
    try {
      const res = await fetch("http://localhost:3001/api/catraca/status");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCatracaStatus({
        estado: data.connected ? "online" : "offline",
        ultimoAcesso: data.lastSeenAt ?? null,
      });
    } catch (e) {
      setCatracaStatus({ estado: "offline", erro: (e as Error).message });
    } finally {
      setTestandoCatraca(false);
    }
  }

  const planosFiltrados = (planos ?? []).filter((p) =>
    (mostrarInativos || p.ativo) &&
    (!busca || p.nome.toLowerCase().includes(busca.toLowerCase())),
  );
  const pag = usePagination(planosFiltrados, page, pageSize);

  function normalizarNome(s: string) {
    return s.trim().toLowerCase().replace(/\s+/g, " ");
  }

  /** Aviso de possível duplicata (Fase 1: planos duplicados na base). */
  function acharDuplicado(nomePlano: string, duracao: number, valorPlano: number): string | null {
    const lista = planos ?? [];
    if (lista.some((p) => normalizarNome(p.nome) === normalizarNome(nomePlano))) {
      return `Já existe um plano com o nome "${nomePlano}".`;
    }
    const mesmo = lista.find((p) => p.duracao_meses === duracao && Number(p.valor_padrao) === valorPlano);
    if (mesmo) {
      return `Já existe um plano de ${fmtDuracaoMeses(duracao)} por ${fmtBRL(valorPlano)} ("${mesmo.nome}").`;
    }
    return null;
  }

  async function inserirPlano() {
    const { error } = await supabase.from("planos").insert({
      nome: nome.trim(), duracao_meses: Number(dur), valor_padrao: Number(valor),
      tipo, cobranca, max_dependentes: Number(maxDep) || 0,
    });
    if (error) toast.error(error.message);
    else {
      toast.success("Plano adicionado");
      setNome(""); setValor(""); setDur("1"); setTipo("mensal"); setCobranca("recorrente"); setMaxDep("0");
      qc.invalidateQueries({ queryKey: ["cfg-planos"] });
    }
    setDuplicado(null);
  }

  async function addPlano() {
    if (!nome || !valor) return toast.error("Preencha nome e valor");
    const motivo = acharDuplicado(nome, Number(dur), Number(valor));
    if (motivo) {
      // Avisa e pede confirmação — criar mesmo assim pode ser legítimo
      // (ex.: mesmo valor, público diferente), mas não pode ser acidente.
      setDuplicado({ nome: nome.trim(), motivo });
      return;
    }
    await inserirPlano();
  }

  function startEdit(p: Plano) {
    setEditingId(p.id);
    setEditNome(p.nome);
    setEditDur(String(p.duracao_meses));
    setEditValor(String(p.valor_padrao));
    setEditTipo(p.tipo ?? "mensal");
    setEditCobranca(p.cobranca ?? "recorrente");
    setEditMaxDep(String(p.max_dependentes ?? 0));
  }

  async function saveEdit() {
    if (!editingId) return;
    if (!editNome || !editValor) return toast.error("Preencha nome e valor");
    const { error } = await supabase.from("planos").update({
      nome: editNome, duracao_meses: Number(editDur), valor_padrao: Number(editValor),
      tipo: editTipo, cobranca: editCobranca, max_dependentes: Number(editMaxDep) || 0,
    }).eq("id", editingId);
    if (error) toast.error(error.message);
    else { toast.success("Plano atualizado"); setEditingId(null); qc.invalidateQueries({ queryKey: ["cfg-planos"] }); }
  }

  async function confirmDelete() {
    if (!delPlano) return;
    // Desativar em vez de excluir (Fase 3, item 6): o plano some das
    // opções de novos contratos, mas o histórico é preservado.
    const { error } = await supabase.from("planos").update({ ativo: false }).eq("id", delPlano.id);
    if (error) toast.error(error.message);
    else { toast.success(`Plano "${delPlano.nome}" desativado — o histórico foi preservado`); qc.invalidateQueries({ queryKey: ["cfg-planos"] }); }
    setDelPlano(null);
  }

  async function reativarPlano(p: Plano) {
    const { error } = await supabase.from("planos").update({ ativo: true }).eq("id", p.id);
    if (error) toast.error(error.message);
    else { toast.success(`Plano "${p.nome}" reativado`); qc.invalidateQueries({ queryKey: ["cfg-planos"] }); }
  }

  async function salvarAcademia() {
    setSalvandoAcad(true);
    const { error } = await supabase.from("configuracoes_academia").update({
      nome_academia: acadNome.trim() || "Thor BJJ CF",
      chave_pix: acadPix.trim() || null,
      whatsapp: acadWhats.replace(/\D/g, "") || null,
    }).eq("id", 1);
    setSalvandoAcad(false);
    if (error) toast.error(error.message);
    else { toast.success("Dados da academia salvos"); setAcadEditado(false); qc.invalidateQueries({ queryKey: ["cfg-academia"] }); }
  }

  // Preenche o formulário de dados da academia quando a linha carrega.
  useEffect(() => {
    if (academia && !acadEditado) {
      setAcadNome(academia.nome_academia ?? "Thor BJJ CF");
      setAcadPix(academia.chave_pix ?? "");
      setAcadWhats(academia.whatsapp ?? "");
    }
  }, [academia, acadEditado]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold sm:text-2xl">Configurações</h1>
        <p className="text-sm text-muted-foreground">Planos da academia</p>
      </header>

      <Card>
        <CardHeader><CardTitle>Planos</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_110px_150px_170px_180px_auto]">
            <div className="space-y-1.5"><Label className="text-xs">Nome</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Bimestral" /></div>
            <div className="space-y-1.5"><Label className="text-xs">Duração (meses)</Label><Input type="number" min={1} value={dur} onChange={(e) => setDur(e.target.value)} /></div>
            <div className="space-y-1.5"><Label className="text-xs">Valor Padrão</Label><Input type="number" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div>
            <div className="space-y-1.5"><Label className="text-xs">Tipo</Label>
              <Select value={tipo} onValueChange={setTipo}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TIPOS_PLANO.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label className="text-xs">Cobrança</Label>
              <Select value={cobranca} onValueChange={setCobranca}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {COBRANCAS_PLANO.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button className="self-end" onClick={addPlano}><Plus className="mr-1 h-4 w-4" /> Adicionar</Button>
          </div>
          {tipo === "familia" && (
            <div className="max-w-xs space-y-1.5">
              <Label className="text-xs">Máx. de dependentes</Label>
              <Input type="number" min={0} value={maxDep} onChange={(e) => setMaxDep(e.target.value)} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Plano mensal com cobrança recorrente já nasce contínuo (renovação automática) quando vira contrato.
            Desativar um plano o tira das opções de novos contratos sem apagar o histórico.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative max-w-sm flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Buscar plano…"
                value={busca} onChange={(e) => { setBusca(e.target.value); setPage(1); }} />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={mostrarInativos}
                onChange={(e) => { setMostrarInativos(e.target.checked); setPage(1); }}
                className="h-4 w-4 accent-primary"
              />
              Mostrar planos desativados
            </label>
          </div>

          <div className="overflow-hidden rounded-md border">
            <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr><th className="px-3 py-2">Nome</th><th className="px-3 py-2">Duração</th><th className="px-3 py-2">Valor</th><th className="px-3 py-2">Tipo / Cobrança</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 w-28"></th></tr>
              </thead>
              <tbody>
                {lPlanos && <TableSkeletonRows rows={4} cols={6} />}
                {!lPlanos && pag.pageItems.length === 0 && (
                  <tr><td colSpan={6}>
                    <EmptyState
                      title="Nenhum plano encontrado."
                      hint={busca ? "Ajuste a busca." : "Cadastre o primeiro plano no formulário acima."}
                    />
                  </td></tr>
                )}
                {!lPlanos && pag.pageItems.map((p) => {
                  const isEditing = editingId === p.id;
                  // Duração que o nome sugere vs. cadastrada (Fase 2): só
                  // avisa — a correção do dado depende da lista oficial
                  // de planos (decisão pendente, ver lista-limpeza-fase1.md).
                  const sugerida = duracaoSugeridaPeloNome(p.nome);
                  const divergente = sugerida !== null && sugerida !== p.duracao_meses;
                  return (
                    <tr key={p.id} className={["border-t border-border", !p.ativo ? "opacity-60" : ""].join(" ")}>
                      <td className="px-3 py-2 font-medium">
                        {isEditing ? <Input value={editNome} onChange={(e) => setEditNome(e.target.value)} /> : p.nome}
                      </td>
                      <td className="px-3 py-2">
                        {isEditing ? <Input type="number" min={1} value={editDur} onChange={(e) => setEditDur(e.target.value)} className="w-20" /> : (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            {fmtDuracaoMeses(p.duracao_meses)}
                            {divergente && (
                              <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning" title={`O nome sugere ${fmtDuracaoMeses(sugerida)}, mas está cadastrado como ${fmtDuracaoMeses(p.duracao_meses)}. Confirme a duração oficial do plano antes de corrigir.`}>
                                Duração divergente do nome — revisar
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {isEditing ? <Input type="number" step="0.01" value={editValor} onChange={(e) => setEditValor(e.target.value)} className="w-28" /> : fmtBRL(p.valor_padrao)}
                      </td>
                      <td className="px-3 py-2">
                        {isEditing ? (
                          <div className="flex flex-col gap-2">
                            <Select value={editTipo} onValueChange={setEditTipo}>
                              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {TIPOS_PLANO.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                              </SelectContent>
                            </Select>
                            <Select value={editCobranca} onValueChange={setEditCobranca}>
                              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {COBRANCAS_PLANO.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                              </SelectContent>
                            </Select>
                            {editTipo === "familia" && (
                              <Input type="number" min={0} value={editMaxDep} onChange={(e) => setEditMaxDep(e.target.value)} className="w-36" placeholder="Máx. dependentes" />
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">
                            {TIPOS_PLANO.find((t) => t.value === p.tipo)?.label ?? p.tipo}
                            {" · "}
                            {p.cobranca === "a_vista" ? "À vista" : "Recorrente"}
                            {p.tipo === "familia" && ` · até ${p.max_dependentes} dep.`}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className={[
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          p.ativo ? "bg-success/15 text-success" : "bg-muted text-muted-foreground",
                        ].join(" ")}>
                          {p.ativo ? "Ativo" : "Desativado"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isEditing ? (
                          <div className="flex justify-end gap-1">
                            <Button size="icon" variant="ghost" onClick={saveEdit} title="Salvar alterações" aria-label={`Salvar alterações do plano ${p.nome}`}><Check className="h-4 w-4 text-success" /></Button>
                            <Button size="icon" variant="ghost" onClick={() => setEditingId(null)} title="Cancelar edição" aria-label="Cancelar edição"><X className="h-4 w-4" /></Button>
                          </div>
                        ) : (
                          <div className="flex justify-end gap-1">
                            <Button size="icon" variant="ghost" onClick={() => startEdit(p)} title="Editar plano" aria-label={`Editar plano ${p.nome}`}><Pencil className="h-4 w-4" /></Button>
                            {p.ativo ? (
                              <Button size="icon" variant="ghost" onClick={() => setDelPlano(p)} title="Desativar plano (preserva o histórico)" aria-label={`Desativar plano ${p.nome}`}><Ban className="h-4 w-4 text-primary" /></Button>
                            ) : (
                              <Button size="icon" variant="ghost" onClick={() => reativarPlano(p)} title="Reativar plano" aria-label={`Reativar plano ${p.nome}`}><Power className="h-4 w-4 text-success" /></Button>
                            )}
                          </div>
                        )}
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
              pageSizeOptions={[5, 10, 25, 50]}
            />
          </div>

        </CardContent>
      </Card>

      {/* Dados da academia (Fase 3, item 6) */}
      <Card>
        <CardHeader><CardTitle>Dados da academia</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            A chave Pix aparece nas mensagens de cobrança e o WhatsApp é o contato oficial da academia.
            Os campos começam vazios — preencha com os dados reais da Thor.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Nome da academia</Label>
              <Input value={acadNome} onChange={(e) => { setAcadNome(e.target.value); setAcadEditado(true); }} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Chave Pix</Label>
              <Input value={acadPix} onChange={(e) => { setAcadPix(e.target.value); setAcadEditado(true); }} placeholder="CPF, CNPJ, e-mail ou telefone" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">WhatsApp (com DDD)</Label>
              <Input value={acadWhats} onChange={(e) => { setAcadWhats(e.target.value); setAcadEditado(true); }} placeholder="(22) 99999-9999" inputMode="tel" />
            </div>
          </div>
          <Button onClick={salvarAcademia} disabled={salvandoAcad || !acadEditado}>
            {salvandoAcad ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Salvar dados da academia
          </Button>
        </CardContent>
      </Card>

      {/* Integrações (Fase 3, item 6) */}
      <Card>
        <CardHeader><CardTitle>Status das integrações</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <div>
                <p className="font-semibold">Catraca facial</p>
                <p className="text-xs text-muted-foreground">
                  {catracaStatus.estado === "desconhecido" && "Status ainda não verificado — o teste alcança o servidor local (porta 3001)."}
                  {catracaStatus.estado === "online" && "Online — servidor local respondendo."}
                  {catracaStatus.estado === "offline" && "Offline ou inalcançável a partir daqui. Verifique se o servidor da catraca está ligado na rede local."}
                </p>
                {catracaStatus.ultimoAcesso && (
                  <p className="text-xs text-muted-foreground">Último sinal: {catracaStatus.ultimoAcesso}</p>
                )}
                {catracaStatus.erro && (
                  <p className="text-xs text-muted-foreground">Detalhe: {catracaStatus.erro}</p>
                )}
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={testarCatraca} disabled={testandoCatraca}>
              {testandoCatraca ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
              Testar conexão
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
            <div className="flex items-center gap-3">
              <Wifi className="h-5 w-5 text-muted-foreground" />
              <div>
                <p className="font-semibold">WhatsApp (Evolution API)</p>
                <p className="text-xs text-muted-foreground">
                  Não configurado neste sistema: a automação de WhatsApp é gerenciada no stack de automação
                  (Evolution API + n8n), fora do Thor BJJ Flow. O número oficial vai no campo WhatsApp acima.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" /> Usuários e Permissões</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Quem pode ver e fazer o quê no sistema. A criação e a troca de perfil acontecem no módulo dedicado{" "}
            <Link to="/app/usuarios" className="font-medium text-primary underline">Usuários</Link>
            {" "}no menu lateral.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {PAPEIS.map((p) => (
              <div key={p.role} className="rounded-lg border bg-muted/30 p-3">
                <p className="font-semibold">
                  {p.label}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    · {perfisResumo?.[p.role] ?? 0} usuário(s)
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{p.descricao}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Perfis de Recepção e Financeiro ainda não existem no sistema — a criação deles
            depende de decisão (ver relatório da Fase 2).
          </p>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!delPlano}
        onOpenChange={(v) => { if (!v) setDelPlano(null); }}
        title="Desativar plano"
        description={`Desativar o plano "${delPlano?.nome}"? Ele some das opções de novos contratos, mas os contratos e o histórico existentes não são afetados. Dá para reativar depois.`}
        confirmLabel="Desativar"
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={!!duplicado}
        onOpenChange={(v) => { if (!v) setDuplicado(null); }}
        title="Plano possivelmente duplicado"
        description={`${duplicado?.motivo ?? ""} Criar "${duplicado?.nome}" mesmo assim?`}
        confirmLabel="Criar mesmo assim"
        onConfirm={inserirPlano}
      />
    </div>
  );
}
