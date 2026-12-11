/**
 * Graduação por mérito — Thor BJJ Flow (Fase 4, item 5).
 *
 * Três abas:
 *   (a) Aptos — frequência acumulada + tempo de faixa (a partir dos
 *       checkins) comparados com os critérios por faixa; quem está apto
 *       pode ser graduado em lote, com registro no histórico do aluno
 *       e atualização da faixa/graus.
 *   (b) Critérios — edição dos critérios por faixa (frequência mínima e
 *       tempo mínimo), salva no banco.
 *   (c) Histórico — graduações aplicadas, com certificado imprimível.
 *
 * O banco NÃO tinha data de início da faixa atual do aluno. O tempo de
 * faixa é estimado pela melhor data disponível (última graduação
 * registrada, data da faixa, início do contrato ativo ou cadastro) e a
 * tela marca quando é aproximado. A cada graduação aplicada o sistema
 * grava a data de início da nova faixa — a partir daí o tempo é exato.
 */

import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useAuth } from "@/lib/auth-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState, TableSkeletonRows } from "@/components/ui-states";
import { FaixaBelt } from "@/components/faixa-belt";
import { CertificadoGraduacaoDialog, type DadosCertificado } from "@/components/certificado-graduacao";
import { dbFase4, type CriterioGraduacao, type HistoricoGraduacao } from "@/lib/turmas";
import {
  ROTULO_ORIGEM_INICIO_FAIXA, aplicarGraduacao, avaliarAptos,
  type AlunoGraduacao, type AvaliacaoApto, type CheckinGraduacao,
  type ContratoAtivoAluno,
} from "@/lib/graduacao";
import { FAIXAS } from "@/lib/faixas";
import { fmtDate } from "@/lib/format";
import { AlertTriangle, Award, CheckCircle2, History, Printer, Settings2 } from "lucide-react";

export const Route = createFileRoute("/app/graduacao")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <Graduacao />
    </ProtectedRoute>
  ),
});

type Aba = "aptos" | "criterios" | "historico";

function Graduacao() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [aba, setAba] = useState<Aba>("aptos");
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [somenteAptos, setSomenteAptos] = useState(false);
  const [confirmandoLote, setConfirmandoLote] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [certificado, setCertificado] = useState<DadosCertificado | null>(null);
  const [certificadoAberto, setCertificadoAberto] = useState(false);

  const { data: alunos, isLoading: loadingAlunos } = useQuery({
    queryKey: ["graduacao-alunos"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("alunos")
        .select("id,nome,faixa,graus,telefone,turma_id,data_inicio_faixa,created_at")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as AlunoGraduacao[];
    },
  });

  const { data: criterios, isLoading: loadingCriterios } = useQuery({
    queryKey: ["criterios-graduacao"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("criterios_graduacao")
        .select("*")
        .order("faixa");
      if (error) throw error;
      return (data ?? []) as CriterioGraduacao[];
    },
  });

  const { data: historico, isLoading: loadingHistorico } = useQuery({
    queryKey: ["historico-graduacoes"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("historico_graduacoes")
        .select("*, aluno:alunos(nome)")
        .order("data_graduacao", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as (HistoricoGraduacao & { aluno: { nome: string } | null })[];
    },
  });

  const { data: checkins } = useQuery({
    queryKey: ["graduacao-checkins"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("checkins")
        .select("id_aluno,data_hora")
        .limit(10000);
      if (error) throw error;
      return (data ?? []) as CheckinGraduacao[];
    },
  });

  const { data: contratosAtivos } = useQuery({
    queryKey: ["graduacao-contratos-ativos"],
    queryFn: async () => {
      const { data, error } = await dbFase4
        .from("contratos")
        .select("id_aluno,data_inicio")
        .eq("status", "ativo");
      if (error) throw error;
      return (data ?? []) as ContratoAtivoAluno[];
    },
  });

  const avaliacoes = useMemo(() => {
    if (!alunos || !criterios) return [];
    const ultimas = new Map<string, HistoricoGraduacao>();
    for (const h of historico ?? []) {
      if (!ultimas.has(h.id_aluno)) ultimas.set(h.id_aluno, h);
    }
    const contratos = new Map((contratosAtivos ?? []).map((c) => [c.id_aluno, c]));
    return avaliarAptos(alunos, criterios, checkins ?? [], ultimas, contratos);
  }, [alunos, criterios, historico, checkins, contratosAtivos]);

  const aptos = useMemo(() => avaliacoes.filter((a) => a.apto), [avaliacoes]);
  const avaliacoesVisiveis = useMemo(
    () => (somenteAptos ? aptos : avaliacoes),
    [somenteAptos, aptos, avaliacoes],
  );

  function toggleSelecionado(id: string) {
    setSelecionados((atual) => {
      const prox = new Set(atual);
      if (prox.has(id)) prox.delete(id);
      else prox.add(id);
      return prox;
    });
  }

  function invalidar() {
    qc.invalidateQueries({ queryKey: ["graduacao-alunos"] });
    qc.invalidateQueries({ queryKey: ["historico-graduacoes"] });
    qc.invalidateQueries({ queryKey: ["graduacao-checkins"] });
  }

  async function aplicarLote() {
    const escolhidos = avaliacoes.filter((a) => a.apto && selecionados.has(a.aluno.id));
    if (escolhidos.length === 0) return;
    setAplicando(true);
    const falhas: string[] = [];
    let aplicados = 0;
    for (const av of escolhidos) {
      try {
        await aplicarGraduacao({
          aluno: av.aluno,
          novaFaixa: av.proximaFaixa!,
          criadoPor: user?.id ?? null,
        });
        aplicados += 1;
      } catch (e) {
        falhas.push(`${av.aluno.nome}: ${(e as Error).message}`);
      }
    }
    setAplicando(false);
    setConfirmandoLote(false);
    setSelecionados(new Set());
    invalidar();
    if (aplicados > 0) {
      toast.success(
        `${aplicados} graduação(ões) aplicada(s) — faixa e graus atualizados e histórico registrado.`,
      );
      setAba("historico");
    }
    if (falhas.length > 0) {
      toast.error(`Falha em ${falhas.length} graduação(ões): ${falhas.join(" | ")}`);
    }
  }

  const isLoading = loadingAlunos || loadingCriterios;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold sm:text-2xl">Graduação por mérito</h1>
        <p className="text-sm text-muted-foreground">
          Frequência acumulada + tempo de faixa indicam quem está apto — critérios definidos pelos professores
        </p>
      </header>

      <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
        <p className="flex items-start gap-2 font-medium">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          O tempo de faixa pode ser aproximado.
        </p>
        <p className="mt-1 pl-6 text-muted-foreground">
          O cadastro antigo não registrava quando o aluno recebeu a faixa atual. O tempo é estimado pela
          melhor data disponível — última graduação registrada, data da faixa, início do contrato ativo ou
          cadastro — e a tabela marca os casos aproximados. A cada graduação aplicada aqui, o sistema passa
          a registrar a data exata da nova faixa.
        </p>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-1">
          <TabButton ativo={aba === "aptos"} onClick={() => setAba("aptos")} icon={<Award className="mr-1 h-3 w-3" />}>
            Aptos ({aptos.length})
          </TabButton>
          <TabButton ativo={aba === "criterios"} onClick={() => setAba("criterios")} icon={<Settings2 className="mr-1 h-3 w-3" />}>
            Critérios
          </TabButton>
          <TabButton ativo={aba === "historico"} onClick={() => setAba("historico")} icon={<History className="mr-1 h-3 w-3" />}>
            Histórico
          </TabButton>
        </div>
        {aba === "aptos" && (
          <Label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={somenteAptos}
              onChange={(e) => setSomenteAptos(e.target.checked)}
              className="h-4 w-4 accent-red-600"
            />
            Mostrar somente aptos
          </Label>
        )}
      </div>

      {aba === "aptos" && (
        <AbaAptos
          loading={isLoading}
          avaliacoes={avaliacoesVisiveis}
          totalAptos={aptos.length}
          selecionados={selecionados}
          onToggle={toggleSelecionado}
          onSelecionarTodos={(ids) => setSelecionados(new Set(ids))}
          onAplicar={() => setConfirmandoLote(true)}
          aplicando={aplicando}
        />
      )}

      {aba === "criterios" && (
        <AbaCriterios
          loading={loadingCriterios}
          criterios={criterios ?? []}
          onSaved={() => qc.invalidateQueries({ queryKey: ["criterios-graduacao"] })}
        />
      )}

      {aba === "historico" && (
        <AbaHistorico
          loading={loadingHistorico}
          historico={historico ?? []}
          onCertificado={(h) => {
            setCertificado({
              alunoNome: h.aluno?.nome ?? "—",
              faixaAnterior: h.faixa_anterior,
              novaFaixa: h.nova_faixa,
              grausNovos: h.graus_novos,
              dataGraduacao: h.data_graduacao,
            });
            setCertificadoAberto(true);
          }}
        />
      )}

      <ConfirmDialog
        open={confirmandoLote}
        onOpenChange={(v) => { if (!v) setConfirmandoLote(false); }}
        title="Aplicar graduação em lote"
        description={`Aplicar a graduação para ${selecionados.size} aluno(s) apto(s)? A faixa e os graus de cada aluno serão atualizados (nova faixa começa com 0 graus) e cada graduação será registrada no histórico.`}
        confirmLabel="Aplicar graduação"
        onConfirm={aplicarLote}
      />
      <CertificadoGraduacaoDialog
        open={certificadoAberto}
        onOpenChange={setCertificadoAberto}
        dados={certificado}
      />
    </div>
  );
}

function TabButton({ ativo, onClick, icon, children }: {
  ativo: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Button size="sm" variant={ativo ? "default" : "ghost"} onClick={onClick}>
      {icon} {children}
    </Button>
  );
}

// --- Aba (a): Aptos -------------------------------------------------------

function AbaAptos({ loading, avaliacoes, totalAptos, selecionados, onToggle, onSelecionarTodos, onAplicar, aplicando }: {
  loading: boolean;
  avaliacoes: AvaliacaoApto[];
  totalAptos: number;
  selecionados: Set<string>;
  onToggle: (id: string) => void;
  onSelecionarTodos: (ids: string[]) => void;
  onAplicar: () => void;
  aplicando: boolean;
}) {
  const aptosIds = avaliacoes.filter((a) => a.apto).map((a) => a.aluno.id);
  const todosSelecionados = aptosIds.length > 0 && aptosIds.every((id) => selecionados.has(id));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          <strong className="text-foreground">{totalAptos}</strong> aluno(s) apto(s) para graduação.
          Frequência = treinos desde o início da faixa atual; tempo = meses na faixa atual.
        </p>
        <Button
          onClick={onAplicar}
          disabled={selecionados.size === 0 || aplicando}
        >
          <CheckCircle2 className="mr-2 h-4 w-4" />
          Aplicar graduação ({selecionados.size} selecionado(s))
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={todosSelecionados}
                    onChange={() => onSelecionarTodos(todosSelecionados ? [] : aptosIds)}
                    aria-label="Selecionar todos os aptos"
                    className="h-4 w-4 accent-red-600"
                  />
                </th>
                <th className="px-4 py-3">Aluno</th>
                <th className="px-4 py-3">Faixa atual → próxima</th>
                <th className="px-4 py-3">Frequência</th>
                <th className="px-4 py-3">Tempo de faixa</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && <TableSkeletonRows rows={8} cols={6} />}
              {!loading && avaliacoes.length === 0 && (
                <tr><td colSpan={6}>
                  <EmptyState
                    title="Nenhum aluno avaliado."
                    hint="Cadastre alunos e critérios para ver quem está apto à graduação."
                  />
                </td></tr>
              )}
              {avaliacoes.map((av) => (
                <tr key={av.aluno.id} className="border-t border-border hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selecionados.has(av.aluno.id)}
                      disabled={!av.apto}
                      onChange={() => onToggle(av.aluno.id)}
                      aria-label={`Selecionar ${av.aluno.nome} para graduação`}
                      className="h-4 w-4 accent-red-600"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{av.aluno.nome}</p>
                    {!av.contratoAtivo && (
                      <p className="text-xs text-muted-foreground">Sem contrato ativo</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2">
                      <FaixaBelt faixa={av.aluno.faixa} graus={av.aluno.graus} />
                      {av.proximaFaixa ? (
                        <>
                          <span className="text-muted-foreground">→</span>
                          <FaixaBelt faixa={av.proximaFaixa} graus={0} />
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">(topo)</span>
                      )}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={av.frequencia >= av.frequenciaMinima ? "font-bold text-green-600" : ""}>
                      {av.frequencia}
                    </span>
                    <span className="text-muted-foreground"> / {av.frequenciaMinima} treinos</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={av.tempoMeses >= av.tempoMinimoMeses ? "font-bold text-green-600" : ""}>
                      {av.tempoMeses}
                    </span>
                    <span className="text-muted-foreground"> / {av.tempoMinimoMeses} meses</span>
                    <p className="text-xs text-muted-foreground">
                      desde {fmtDate(av.inicioFaixa.data)}
                      {av.inicioFaixa.aproximado && (
                        <span title={ROTULO_ORIGEM_INICIO_FAIXA[av.inicioFaixa.origem]}> (aprox.)</span>
                      )}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {av.apto ? (
                      <Badge className="bg-green-600 hover:bg-green-600">Apto</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground" title={av.motivoNaoApto ?? ""}>
                        {av.motivoNaoApto}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// --- Aba (b): Critérios ----------------------------------------------------

function AbaCriterios({ loading, criterios, onSaved }: {
  loading: boolean;
  criterios: CriterioGraduacao[];
  onSaved: () => void;
}) {
  const [valores, setValores] = useState<Record<string, { freq: string; tempo: string }>>({});
  const [salvando, setSalvando] = useState(false);

  // Inicializa os campos quando os critérios chegam do banco.
  useEffect(() => {
    if (criterios.length === 0) return;
    setValores(
      Object.fromEntries(
        criterios.map((c) => [c.faixa, { freq: String(c.frequencia_minima), tempo: String(c.tempo_minimo_meses) }]),
      ),
    );
  }, [criterios]);

  function setCampo(faixa: string, campo: "freq" | "tempo", valor: string) {
    setValores((atual) => ({
      ...atual,
      [faixa]: { ...(atual[faixa] ?? { freq: "0", tempo: "0" }), [campo]: valor },
    }));
  }

  async function salvar() {
    setSalvando(true);
    const falhas: string[] = [];
    for (const faixa of FAIXAS) {
      const v = valores[faixa];
      if (!v) continue;
      const freq = Math.max(0, Math.floor(Number(v.freq) || 0));
      const tempo = Math.max(0, Math.floor(Number(v.tempo) || 0));
      const { error } = await dbFase4
        .from("criterios_graduacao")
        .upsert({ faixa, frequencia_minima: freq, tempo_minimo_meses: tempo }, { onConflict: "faixa" });
      if (error) falhas.push(`${faixa}: ${error.message}`);
    }
    setSalvando(false);
    if (falhas.length > 0) {
      toast.error(`Falha ao salvar: ${falhas.join(" | ")}`);
    } else {
      toast.success("Critérios de graduação salvos");
      onSaved();
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Frequência mínima = treinos acumulados desde o início da faixa atual. Tempo mínimo = meses na
        faixa atual. Os critérios valem para sair da faixa — a faixa Preta não tem próxima faixa, por
        isso os valores dela ficam em zero (graduação de graus da Preta é manual).
      </p>
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Faixa (sair desta faixa)</th>
                <th className="px-4 py-3">Frequência mínima (treinos)</th>
                <th className="px-4 py-3">Tempo mínimo (meses)</th>
              </tr>
            </thead>
            <tbody>
              {loading && <TableSkeletonRows rows={9} cols={3} />}
              {!loading && FAIXAS.map((faixa) => {
                const v = valores[faixa] ?? { freq: "0", tempo: "0" };
                const isPreta = faixa === "Preta";
                return (
                  <tr key={faixa} className="border-t border-border hover:bg-muted/30">
                    <td className="px-4 py-3"><FaixaBelt faixa={faixa} graus={0} showLabel /></td>
                    <td className="px-4 py-3">
                      <Input
                        type="number" min={0} inputMode="numeric" className="w-28"
                        value={v.freq}
                        disabled={isPreta}
                        onChange={(e) => setCampo(faixa, "freq", e.target.value)}
                        aria-label={`Frequência mínima para sair da faixa ${faixa}`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Input
                        type="number" min={0} inputMode="numeric" className="w-28"
                        value={v.tempo}
                        disabled={isPreta}
                        onChange={(e) => setCampo(faixa, "tempo", e.target.value)}
                        aria-label={`Tempo mínimo para sair da faixa ${faixa}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex justify-end">
        <Button onClick={salvar} disabled={salvando || loading}>Salvar critérios</Button>
      </div>
    </div>
  );
}

// --- Aba (c): Histórico ----------------------------------------------------

function AbaHistorico({ loading, historico, onCertificado }: {
  loading: boolean;
  historico: (HistoricoGraduacao & { aluno: { nome: string } | null })[];
  onCertificado: (h: HistoricoGraduacao & { aluno: { nome: string } | null }) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Graduações aplicadas pelo sistema. O certificado usa a arte da academia (preto, vermelho e branco).
      </p>
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Aluno</th>
                <th className="px-4 py-3">Graduação</th>
                <th className="px-4 py-3">Graus</th>
                <th className="px-4 py-3 w-12"></th>
              </tr>
            </thead>
            <tbody>
              {loading && <TableSkeletonRows rows={6} cols={5} />}
              {!loading && historico.length === 0 && (
                <tr><td colSpan={5}>
                  <EmptyState
                    title="Nenhuma graduação registrada ainda."
                    hint="Aplique graduações na aba Aptos — elas aparecem aqui com o certificado."
                  />
                </td></tr>
              )}
              {historico.map((h) => (
                <tr key={h.id} className="border-t border-border hover:bg-muted/30">
                  <td className="px-4 py-3 whitespace-nowrap">{fmtDate(h.data_graduacao)}</td>
                  <td className="px-4 py-3 font-medium">{h.aluno?.nome ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2">
                      <FaixaBelt faixa={h.faixa_anterior} graus={h.graus_anterior} />
                      <span className="text-muted-foreground">→</span>
                      <FaixaBelt faixa={h.nova_faixa} graus={h.graus_novos} />
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {h.graus_anterior}º → {h.graus_novos}º
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="outline" size="sm" onClick={() => onCertificado(h)}>
                      <Printer className="mr-1 h-4 w-4" /> Certificado
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
