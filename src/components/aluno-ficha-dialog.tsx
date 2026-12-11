/**
 * Ficha do aluno — Thor BJJ Flow (Fase 2 do plano UI/UX).
 *
 * A tela mais importante do sistema: tudo do aluno num só lugar, com os
 * MESMOS números da lista, do Financeiro e da Frequência (mesmas fontes:
 * contratos, transacoes e checkins — ver src/lib/metricas.ts).
 *
 * - Resumo: foto (quando cadastrada depois do monitor v10), faixa/graus,
 *   tempo de faixa, último acesso, plano e vencimento, situação financeira.
 * - Frequência: presenças 30/90 dias a partir dos checkins da catraca,
 *   média semanal e grade dos últimos 30 dias.
 * - Financeiro: parcelas, pagamentos, próxima parcela com mensagem de
 *   cobrança para copiar e baixa direto da ficha.
 * - Documentos: contratos como documentos vigentes. Termo de
 *   responsabilidade digital AINDA NÃO EXISTE no sistema — o cadastro
 *   por link com termo assinado é Fase 4 do plano.
 *
 * Ações diretas: WhatsApp, Editar, Trocar plano, Cadastrar facial e
 * Cancelar contrato. "Trancar acesso" NÃO está aqui: não existe campo
 * de bloqueio no schema (ver relatório da Fase 2 — decisão pendente).
 */

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { fmtBRL, fmtCompetencia, fmtDate, fmtTelefone } from "@/lib/format";
import { valorMensalContrato } from "@/lib/metricas";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FaixaBelt } from "@/components/faixa-belt";
import { TermoDialog, type TermoAssinado } from "@/components/termo-dialog";
import { dbFase4 } from "@/lib/portal";
import { AlunoFormDialog, type AlunoEditPayload } from "@/components/aluno-form-dialog";
import { CatracaFacialDialog } from "@/components/catraca-facial-dialog";
import { TrocarPlanoDialog } from "@/components/trocar-plano-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PagamentoDialog, formaLabel, type TransacaoPagamento } from "@/components/pagamento-dialog";
import { RenovacaoToggle } from "@/components/renovacao-toggle";
import { TableSkeletonRows, EmptyState, KpiSkeleton } from "@/components/ui-states";
import {
  MessageCircle, Pencil, ArrowRightLeft, Camera, Ban, Copy, Check, Wallet,
} from "lucide-react";
import { toast } from "sonner";

interface ContratoFicha {
  id: string;
  status: string;
  data_inicio: string;
  data_fim: string;
  dia_vencimento: number;
  valor_total: number;
  renovacao_automatica: boolean | null;
  planos: { nome: string; duracao_meses: number } | null;
}

interface ParcelaFicha extends TransacaoPagamento {
  data_vencimento: string;
  data_pagamento: string | null;
  competencia: string | null;
  status: "pendente" | "pago" | "cancelado";
}

interface CheckinFicha {
  id: string;
  data_hora: string;
  origem: string;
}

export function AlunoFichaDialog({
  alunoId, open, onOpenChange,
}: {
  alunoId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState("resumo");
  const [editando, setEditando] = useState(false);
  const [trocarPlano, setTrocarPlano] = useState(false);
  const [facial, setFacial] = useState(false);
  const [cancelando, setCancelando] = useState<ContratoFicha | null>(null);
  const [baixando, setBaixando] = useState<ParcelaFicha | null>(null);
  const [fotoOk, setFotoOk] = useState(true);
  const [fotoPortalOk, setFotoPortalOk] = useState(true);
  const [copiado, setCopiado] = useState(false);
  // Fase 4: termo de responsabilidade assinado (aba Termo).
  const [termoSelecionado, setTermoSelecionado] = useState<TermoAssinado | null>(null);

  const hojeISO = new Date().toISOString().slice(0, 10);
  const ha90dias = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();

  const { data: aluno, isLoading: lAluno } = useQuery({
    queryKey: ["ficha-aluno", alunoId],
    enabled: open && !!alunoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alunos")
        .select("id,nome,faixa,graus,matricula,data_nascimento,telefone,email,cpf,id_responsavel,observacoes,endereco_rua,endereco_numero,endereco_bairro,endereco_cidade,endereco_cep,endereco_uf,titular_id,foto_url")
        .eq("id", alunoId!)
        .maybeSingle();
      if (error) throw error;
      return data as (AlunoEditPayload & { matricula?: number | null }) | null;
    },
  });

  const { data: contratos } = useQuery({
    queryKey: ["ficha-contratos", alunoId],
    enabled: open && !!alunoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contratos")
        .select("id,status,data_inicio,data_fim,dia_vencimento,valor_total,renovacao_automatica,planos(nome,duracao_meses)")
        .eq("id_aluno", alunoId!)
        .order("data_inicio", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ContratoFicha[];
    },
  });

  const { data: parcelas } = useQuery({
    queryKey: ["ficha-transacoes", alunoId],
    enabled: open && !!alunoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transacoes")
        .select("id,descricao,categoria,valor,data_vencimento,data_pagamento,competencia,status,forma_pagamento")
        .eq("id_aluno", alunoId!)
        .eq("tipo", "receita")
        .order("data_vencimento", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ParcelaFicha[];
    },
  });

  const { data: checkins } = useQuery({
    queryKey: ["ficha-checkins", alunoId],
    enabled: open && !!alunoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("checkins")
        .select("id,data_hora,origem")
        .eq("id_aluno", alunoId!)
        .gte("data_hora", ha90dias)
        .order("data_hora", { ascending: false });
      if (error) throw error;
      return (data ?? []) as CheckinFicha[];
    },
  });

  const { data: responsavel } = useQuery({
    queryKey: ["ficha-responsavel", aluno?.id_responsavel],
    enabled: open && !!aluno?.id_responsavel,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("responsaveis")
        .select("id,nome,cpf,telefone,email")
        .eq("id", aluno!.id_responsavel!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: vinculos } = useQuery({
    queryKey: ["ficha-vinculos", alunoId, aluno?.titular_id],
    enabled: open && !!alunoId,
    queryFn: async () => {
      const [deps, titular] = await Promise.all([
        supabase.from("alunos").select("id,nome").eq("titular_id", alunoId!),
        aluno?.titular_id
          ? supabase.from("alunos").select("id,nome").eq("id", aluno.titular_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      return {
        dependentes: (deps.data ?? []) as { id: string; nome: string }[],
        titularNome: (titular.data as { nome?: string } | null)?.nome ?? null,
      };
    },
  });

  // Fase 4: termos de responsabilidade assinados (tabela termo_assinaturas,
  // criada na aprovação do cadastro por link). O fallback lê o cadastro
  // aprovado caso o termo não tenha sido copiado para termo_assinaturas.
  const { data: termos } = useQuery({
    queryKey: ["ficha-termos", alunoId],
    enabled: open && !!alunoId,
    queryFn: async () => {
      const [t, c] = await Promise.all([
        dbFase4.from("termo_assinaturas")
          .select("id,id_cadastro,texto_termo,termo_versao,assinatura_nome,data_assinatura")
          .eq("id_aluno", alunoId!)
          .order("data_assinatura", { ascending: false }),
        dbFase4.from("cadastros_pendentes")
          .select("id,termo_texto,termo_versao,assinatura_nome,data_assinatura")
          .eq("id_aluno", alunoId!)
          .eq("status", "aprovado")
          .order("data_assinatura", { ascending: false }),
      ]);
      if (t.error) throw new Error(t.error.message);
      if (c.error) throw new Error(c.error.message);
      const nomeAluno = aluno?.nome ?? "";
      const vinculados = new Set(
        ((t.data ?? []) as Array<{ id_cadastro: string | null }>)
          .map((x) => x.id_cadastro)
          .filter(Boolean),
      );
      const lista: TermoAssinado[] = (
        (t.data ?? []) as Array<{
          texto_termo: string; termo_versao: string; assinatura_nome: string; data_assinatura: string;
        }>
      ).map((x) => ({
        alunoNome: nomeAluno,
        textoTermo: x.texto_termo,
        termoVersao: x.termo_versao,
        assinaturaNome: x.assinatura_nome,
        dataAssinatura: x.data_assinatura,
      }));
      for (const cad of (c.data ?? []) as Array<{
        id: string; termo_texto: string; termo_versao: string; assinatura_nome: string; data_assinatura: string;
      }>) {
        if (!vinculados.has(cad.id)) {
          lista.push({
            alunoNome: nomeAluno,
            textoTermo: cad.termo_texto,
            termoVersao: cad.termo_versao,
            assinaturaNome: cad.assinatura_nome,
            dataAssinatura: cad.data_assinatura,
          });
        }
      }
      return lista;
    },
  });

  const contratoAtivo = (contratos ?? []).find((c) => c.status === "ativo");
  const freq30 = useMemo(() => {
    const d30 = Date.now() - 30 * 24 * 3600 * 1000;
    return (checkins ?? []).filter((c) => new Date(c.data_hora).getTime() >= d30).length;
  }, [checkins]);
  const freq90 = checkins?.length ?? 0;
  const ultimoAcesso = checkins?.[0]?.data_hora ?? null;
  const mediaSemanal90 = freq90 > 0 ? (freq90 / (90 / 7)).toFixed(1) : "0";
  const emAberto = (parcelas ?? [])
    .filter((p) => p.status === "pendente")
    .reduce((s, p) => s + Number(p.valor), 0);
  const pagoTotal = (parcelas ?? [])
    .filter((p) => p.status === "pago")
    .reduce((s, p) => s + Number(p.valor), 0);
  const proximaParcela = (parcelas ?? [])
    .filter((p) => p.status === "pendente")
    .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))[0];
  const atrasado = !!proximaParcela && proximaParcela.data_vencimento < hojeISO;

  // Grade dos últimos 30 dias (um quadrado por dia com presença).
  const grade30 = useMemo(() => {
    const dias = new Set((checkins ?? []).map((c) => c.data_hora.slice(0, 10)));
    return Array.from({ length: 30 }).map((_, i) => {
      const d = new Date(Date.now() - (29 - i) * 24 * 3600 * 1000);
      const iso = d.toISOString().slice(0, 10);
      return { iso, dia: d.getDate(), presente: dias.has(iso), hoje: iso === hojeISO };
    });
  }, [checkins, hojeISO]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["ficha-aluno", alunoId] });
    qc.invalidateQueries({ queryKey: ["ficha-contratos", alunoId] });
    qc.invalidateQueries({ queryKey: ["ficha-transacoes", alunoId] });
    qc.invalidateQueries({ queryKey: ["ficha-checkins", alunoId] });
    qc.invalidateQueries({ queryKey: ["ficha-termos", alunoId] });
    qc.invalidateQueries({ queryKey: ["alunos-list"] });
    qc.invalidateQueries({ queryKey: ["transacoes"] });
    qc.invalidateQueries({ queryKey: ["contratos-list"] });
    qc.invalidateQueries({ queryKey: ["dashboard-financeiro"] });
  }

  async function confirmarCancelamento() {
    if (!cancelando) return;
    const { error } = await supabase
      .from("contratos")
      .update({ status: "cancelado", data_cancelamento: new Date().toISOString().slice(0, 10) })
      .eq("id", cancelando.id);
    if (error) toast.error(error.message);
    else { toast.success("Contrato cancelado"); invalidate(); }
    setCancelando(null);
  }

  async function copiarCobranca() {
    if (!proximaParcela || !aluno) return;
    const texto =
      `Olá, ${aluno.nome}! Aqui é da Thor BJJ CF. ` +
      `Sua mensalidade de ${fmtBRL(proximaParcela.valor)} vence em ${fmtDate(proximaParcela.data_vencimento)}` +
      `${proximaParcela.descricao ? ` (${proximaParcela.descricao})` : ""}. ` +
      `Pague via Pix e envie o comprovante por aqui. Oss!`;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
      toast.success("Mensagem de cobrança copiada");
    } catch {
      toast.error("Não foi possível copiar — copie manualmente");
    }
  }

  const idade = aluno?.data_nascimento
    ? Math.floor((Date.now() - new Date(aluno.data_nascimento).getTime()) / (365.25 * 24 * 3600 * 1000))
    : null;
  const telDigits = (aluno?.telefone ?? "").replace(/\D/g, "");
  // Foto: primeiro a do portal (alunos.foto_url), depois a da catraca
  // local, por último as iniciais. Ao trocar de aluno, reseta os erros.
  useEffect(() => {
    setFotoOk(true);
    setFotoPortalOk(true);
  }, [aluno?.id]);
  const fotoCatraca = aluno?.matricula ? `http://localhost:3001/api/aluno-foto/${aluno.matricula}` : null;
  const fotoPortalOkAqui = Boolean(aluno?.foto_url && fotoPortalOk);
  const fotoSrc = fotoPortalOkAqui ? aluno!.foto_url! : fotoOk ? fotoCatraca : null;

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Ficha do aluno</DialogTitle>
        </DialogHeader>

        {lAluno && (
          <div className="space-y-3">
            <KpiSkeleton />
            <KpiSkeleton />
          </div>
        )}
        {!lAluno && !aluno && (
          <EmptyState title="Aluno não encontrado." hint="Ele pode ter sido excluído. Feche e tente novamente pela lista de alunos." />
        )}
        {!lAluno && aluno && (
          <div className="space-y-4">
            {/* Cabeçalho da ficha */}
            <div className="flex flex-wrap items-start gap-4">
              {fotoSrc ? (
                <img
                  src={fotoSrc}
                  alt={`Foto de ${aluno.nome}`}
                  className="h-20 w-20 rounded-full object-cover ring-2 ring-primary/40"
                  onError={() => {
                    if (fotoPortalOkAqui) setFotoPortalOk(false);
                    else setFotoOk(false);
                  }}
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary/15 text-2xl font-bold text-primary ring-2 ring-primary/40">
                  {aluno.nome.split(" ").map((p) => p[0]).slice(0, 2).join("")}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-bold">{aluno.nome}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <FaixaBelt faixa={aluno.faixa} graus={aluno.graus} size="md" />
                  <span
                    className={[
                      "rounded-full px-2 py-0.5 text-xs font-medium",
                      atrasado ? "bg-primary/15 text-primary" : "bg-success/15 text-success",
                    ].join(" ")}
                  >
                    {atrasado ? "Em atraso" : "Em dia"}
                  </span>
                  {aluno.matricula ? (
                    <span className="text-xs text-muted-foreground">Matrícula {aluno.matricula}</span>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {fmtTelefone(aluno.telefone)}
                  {aluno.email ? ` · ${aluno.email}` : ""}
                  {idade !== null ? ` · ${idade} anos` : ""}
                </p>
                {vinculos?.titularNome && (
                  <p className="text-xs text-muted-foreground">Dependente de {vinculos.titularNome}</p>
                )}
                {vinculos && vinculos.dependentes.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Titular de: {vinculos.dependentes.map((d) => d.nome).join(", ")}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {telDigits && (
                  <a
                    href={`https://wa.me/55${telDigits}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-success/15 px-3 py-2 text-sm font-medium text-success hover:bg-success/25"
                    title="Conversar no WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" /> WhatsApp
                  </a>
                )}
                <Button variant="outline" size="sm" onClick={() => setEditando(true)} title="Editar dados do aluno">
                  <Pencil className="mr-1 h-3 w-3" /> Editar
                </Button>
                <Button variant="outline" size="sm" onClick={() => setTrocarPlano(true)} title="Trocar o plano do aluno">
                  <ArrowRightLeft className="mr-1 h-3 w-3" /> Trocar plano
                </Button>
                <Button variant="outline" size="sm" onClick={() => setFacial(true)} title="Cadastrar a facial do aluno na catraca">
                  <Camera className="mr-1 h-3 w-3" /> Cadastrar facial
                </Button>
              </div>
            </div>

            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="flex w-full max-w-full overflow-x-auto sm:grid sm:grid-cols-5">
                <TabsTrigger value="resumo" className="shrink-0">Resumo</TabsTrigger>
                <TabsTrigger value="frequencia" className="shrink-0">Frequência</TabsTrigger>
                <TabsTrigger value="financeiro" className="shrink-0">Financeiro</TabsTrigger>
                <TabsTrigger value="documentos" className="shrink-0">Documentos</TabsTrigger>
                <TabsTrigger value="termo" className="shrink-0">Termo</TabsTrigger>
              </TabsList>

              <TabsContent value="resumo" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <MiniStat label="Último acesso" value={ultimoAcesso ? fmtDate(ultimoAcesso) : "—"} />
                  <MiniStat label="Frequência · 30 dias" value={`${freq30} treinos`} />
                  <MiniStat label="Frequência · 90 dias" value={`${freq90} treinos`} />
                  <MiniStat label="Média semanal" value={`${mediaSemanal90}x / semana`} />
                </div>

                <div className="rounded-lg border bg-card p-4">
                  <h3 className="font-semibold">Contrato ativo</h3>
                  {contratoAtivo ? (
                    <div className="mt-2 space-y-1 text-sm">
                      <p><span className="text-muted-foreground">Plano: </span>{contratoAtivo.planos?.nome ?? "—"}</p>
                      <p><span className="text-muted-foreground">Início: </span>{fmtDate(contratoAtivo.data_inicio)} · <span className="text-muted-foreground">Vencimento: </span>{fmtDate(contratoAtivo.data_fim)} (dia {contratoAtivo.dia_vencimento})</p>
                      <p><span className="text-muted-foreground">Valor mensal: </span>{fmtBRL(valorMensalContrato({ valor_total: contratoAtivo.valor_total, duracao_meses: contratoAtivo.planos?.duracao_meses ?? 1, status: contratoAtivo.status, data_fim: contratoAtivo.data_fim }))} · <span className="text-muted-foreground">Total: </span>{fmtBRL(contratoAtivo.valor_total)}</p>
                      <div className="pt-1">
                        <RenovacaoToggle
                          contratoId={contratoAtivo.id}
                          renovacao={!!contratoAtivo.renovacao_automatica}
                          alunoNome={aluno.nome}
                          planoNome={contratoAtivo.planos?.nome ?? "—"}
                          dataFim={contratoAtivo.renovacao_automatica ? null : contratoAtivo.data_fim}
                          onChanged={invalidate}
                        />
                        {contratoAtivo.renovacao_automatica && (
                          <p className="mt-1 text-xs text-muted-foreground">A próxima cobrança é gerada 7 dias antes do vencimento (dia {contratoAtivo.dia_vencimento}).</p>
                        )}
                      </div>
                      <div className="pt-2">
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelando(contratoAtivo)} title="Cancelar o contrato ativo">
                          <Ban className="mr-1 h-3 w-3" /> Cancelar contrato
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">Sem contrato ativo. Use “Trocar plano” para criar um novo contrato.</p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border bg-card p-4">
                    <h3 className="font-semibold">Situação financeira</h3>
                    <div className="mt-2 space-y-1 text-sm">
                      <p className="flex justify-between"><span className="text-muted-foreground">Em aberto</span><span className="font-medium text-warning">{fmtBRL(emAberto)}</span></p>
                      <p className="flex justify-between"><span className="text-muted-foreground">Já pago</span><span className="font-medium text-success">{fmtBRL(pagoTotal)}</span></p>
                      <p className="flex justify-between"><span className="text-muted-foreground">Próxima parcela</span><span className="font-medium">{proximaParcela ? `${fmtBRL(proximaParcela.valor)} · ${fmtDate(proximaParcela.data_vencimento)}` : "—"}</span></p>
                    </div>
                    {proximaParcela && (
                      <Button variant="outline" size="sm" className="mt-3" onClick={copiarCobranca} title="Copiar mensagem de cobrança para enviar no WhatsApp">
                        {copiado ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
                        {copiado ? "Copiado!" : "Copiar mensagem de cobrança"}
                      </Button>
                    )}
                  </div>
                  <div className="rounded-lg border bg-card p-4">
                    <h3 className="font-semibold">Dados</h3>
                    <div className="mt-2 space-y-1 text-sm">
                      <p><span className="text-muted-foreground">CPF: </span>{aluno.cpf ?? "—"}</p>
                      <p><span className="text-muted-foreground">Nascimento: </span>{fmtDate(aluno.data_nascimento)}{idade !== null ? ` (${idade} anos)` : ""}</p>
                      <p><span className="text-muted-foreground">Endereço: </span>{[aluno.endereco_rua, aluno.endereco_numero, aluno.endereco_bairro, aluno.endereco_cidade, aluno.endereco_uf].filter(Boolean).join(", ") || "—"}</p>
                      {responsavel && (
                        <p><span className="text-muted-foreground">Responsável: </span>{responsavel.nome}{responsavel.telefone ? ` · ${fmtTelefone(responsavel.telefone)}` : ""}</p>
                      )}
                      {aluno.observacoes && (
                        <p><span className="text-muted-foreground">Observações: </span>{aluno.observacoes}</p>
                      )}
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="frequencia" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <MiniStat label="Últimos 30 dias" value={`${freq30} treinos`} />
                  <MiniStat label="Últimos 90 dias" value={`${freq90} treinos`} />
                  <MiniStat label="Média semanal (90d)" value={`${mediaSemanal90}x`} />
                </div>
                <div className="rounded-lg border bg-card p-4">
                  <h3 className="font-semibold">Últimos 30 dias</h3>
                  <p className="text-xs text-muted-foreground">Cada quadrado é um dia — vermelho é dia de treino (registro da catraca ou manual).</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {grade30.map((d) => (
                      <span
                        key={d.iso}
                        title={`${fmtDate(d.iso)}${d.presente ? " — treinou" : " — sem treino"}`}
                        className={[
                          "flex h-7 w-7 items-center justify-center rounded text-[10px] font-medium",
                          d.presente ? "bg-primary text-white" : "bg-muted text-muted-foreground",
                          d.hoje ? "ring-2 ring-primary/60" : "",
                        ].join(" ")}
                      >
                        {d.dia}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="overflow-hidden rounded-lg border bg-card">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <tr><th className="px-4 py-3">Data / Hora</th><th className="px-4 py-3">Origem</th></tr>
                    </thead>
                    <tbody>
                      {(checkins ?? []).length === 0 && (
                        <tr><td colSpan={2}><EmptyState title="Sem check-ins nos últimos 90 dias." hint="Os registros aparecem aqui quando o aluno passa na catraca ou quando a recepção registra um check-in manual." /></td></tr>
                      )}
                      {(checkins ?? []).slice(0, 15).map((c) => {
                        const d = new Date(c.data_hora);
                        return (
                          <tr key={c.id} className="border-t border-border">
                            <td className="px-4 py-2.5">
                              {d.toLocaleDateString("pt-BR")}{" "}
                              <span className="text-muted-foreground">{d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={["rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", c.origem === "catraca" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"].join(" ")}>{c.origem}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </TabsContent>

              <TabsContent value="financeiro" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-3">
                  <MiniStat label="Em aberto" value={fmtBRL(emAberto)} />
                  <MiniStat label="Já pago" value={fmtBRL(pagoTotal)} />
                </div>
                {proximaParcela && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm">
                    <span>Próxima parcela: <strong>{fmtBRL(proximaParcela.valor)}</strong> · vence {fmtDate(proximaParcela.data_vencimento)}</span>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={copiarCobranca} title="Copiar mensagem de cobrança para enviar no WhatsApp">
                        {copiado ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
                        {copiado ? "Copiado!" : "Copiar cobrança"}
                      </Button>
                      <Button size="sm" onClick={() => setBaixando(proximaParcela)} title="Dar baixa nesta parcela">
                        <Wallet className="mr-1 h-3 w-3" /> Dar baixa
                      </Button>
                    </div>
                  </div>
                )}
                <div className="overflow-hidden rounded-lg border bg-card">
                  <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <tr><th className="px-4 py-3">Vencimento</th><th className="px-4 py-3">Competência</th><th className="px-4 py-3">Descrição</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Pagamento</th><th className="px-4 py-3 w-24"></th></tr>
                    </thead>
                    <tbody>
                      {(parcelas ?? []).length === 0 && (
                        <tr><td colSpan={7}><EmptyState title="Sem parcelas." hint="As parcelas são geradas quando o aluno fecha um contrato. Use “Trocar plano” para criar um contrato." /></td></tr>
                      )}
                      {(parcelas ?? []).map((p) => {
                        const atr = p.status === "pendente" && p.data_vencimento < hojeISO;
                        return (
                          <tr key={p.id} className="border-t border-border">
                            <td className="px-4 py-2.5">{fmtDate(p.data_vencimento)}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{fmtCompetencia(p.competencia ?? p.data_vencimento.slice(0, 7))}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{p.descricao ?? p.categoria}</td>
                            <td className="px-4 py-2.5 font-medium">{fmtBRL(p.valor)}</td>
                            <td className="px-4 py-2.5">
                              <span className={["rounded-full px-2 py-0.5 text-xs", p.status === "pago" ? "bg-success/15 text-success" : atr ? "bg-primary/20 text-primary" : "bg-warning/15 text-warning"].join(" ")}>
                                {p.status === "pago" ? "Pago" : atr ? "Atrasado" : "Pendente"}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">{p.data_pagamento ? `${fmtDate(p.data_pagamento)} · ${formaLabel(p.forma_pagamento)}` : "—"}</td>
                            <td className="px-4 py-2.5 text-right">
                              {p.status === "pendente" && (
                                <Button variant="outline" size="sm" onClick={() => setBaixando(p)} title={`Dar baixa na parcela de ${fmtBRL(p.valor)}`}>
                                  <Check className="mr-1 h-3 w-3" /> Baixar
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Ver o Financeiro completo em{" "}
                  <Link to="/app/financeiro" className="font-medium text-primary underline" onClick={() => onOpenChange(false)}>
                    Financeiro
                  </Link>
                  .
                </p>
              </TabsContent>

              <TabsContent value="documentos" className="space-y-4 pt-4">
                <div className="overflow-hidden rounded-lg border bg-card">
                  <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <tr><th className="px-4 py-3">Documento</th><th className="px-4 py-3">Período</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Status</th></tr>
                    </thead>
                    <tbody>
                      {(contratos ?? []).length === 0 && (
                        <tr><td colSpan={4}><EmptyState title="Nenhum contrato." hint="Os contratos do aluno aparecem aqui como documentos vigentes." /></td></tr>
                      )}
                      {(contratos ?? []).map((c) => (
                        <tr key={c.id} className="border-t border-border">
                          <td className="px-4 py-2.5 font-medium">Contrato — {c.planos?.nome ?? "Plano"}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(c.data_inicio)} a {fmtDate(c.data_fim)}</td>
                          <td className="px-4 py-2.5">{fmtBRL(c.valor_total)}</td>
                          <td className="px-4 py-2.5">{c.status === "ativo" ? "Ativo" : "Cancelado"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
                <p className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                  O termo de responsabilidade assinado pelo aluno (cadastro por link, Fase 4) está na aba{" "}
                  <strong>Termo</strong> desta ficha. O contrato acima é o documento vigente do aluno.
                </p>
              </TabsContent>

              {/* Fase 4: termo de responsabilidade assinado (cadastro por link). */}
              <TabsContent value="termo" className="space-y-4 pt-4">
                {(termos ?? []).length === 0 && (
                  <EmptyState
                    title="Nenhum termo assinado."
                    hint="O termo aparece aqui quando o aluno se cadastra pelo link /cadastro e a recepção aprova o cadastro em /app/cadastros. Alunos cadastrados antes da Fase 4 não têm termo digital — use o cadastro por link para coletar a assinatura."
                  />
                )}
                <div className="overflow-hidden rounded-lg border bg-card">
                  {(termos ?? []).map((t) => (
                    <div key={`${t.dataAssinatura}-${t.assinaturaNome}`} className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4 last:border-b-0">
                      <div>
                        <p className="font-medium">Termo de responsabilidade — {t.termoVersao}</p>
                        <p className="text-sm text-muted-foreground">
                          Assinado por {t.assinaturaNome} em{" "}
                          {t.dataAssinatura
                            ? new Date(t.dataAssinatura).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
                            : "—"}
                        </p>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => setTermoSelecionado({ ...t, alunoNome: aluno?.nome ?? t.alunoNome })} title="Ver o termo assinado e imprimir/salvar em PDF">
                        Ver / imprimir
                      </Button>
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>
          </div>
        )}
      </DialogContent>
    </Dialog>

      {/* Diálogos filhos — as ações da ficha abrem os fluxos já existentes */}
      <AlunoFormDialog
        open={editando}
        onOpenChange={setEditando}
        aluno={aluno ?? null}
        onSaved={invalidate}
      />
      <TrocarPlanoDialog
        open={trocarPlano}
        onOpenChange={setTrocarPlano}
        alunoId={aluno?.id ?? null}
        alunoNome={aluno?.nome}
        onSaved={invalidate}
      />
      <CatracaFacialDialog
        open={facial}
        onOpenChange={setFacial}
        alunoId={aluno?.id ?? ""}
        alunoNome={aluno?.nome ?? ""}
        alunoCpf={aluno?.cpf ?? ""}
        alunoMatricula={aluno?.matricula ? String(aluno.matricula) : ""}
      />
      <PagamentoDialog
        transacao={baixando}
        onOpenChange={(v) => { if (!v) setBaixando(null); }}
        onSaved={invalidate}
      />
      {/* Fase 4: visualização/impressão do termo assinado */}
      <TermoDialog
        open={!!termoSelecionado}
        onOpenChange={(v) => { if (!v) setTermoSelecionado(null); }}
        termo={termoSelecionado}
      />
      <ConfirmDialog
        open={!!cancelando}
        onOpenChange={(v) => { if (!v) setCancelando(null); }}
        title="Cancelar contrato"
        description={cancelando ? `Cancelar o contrato de "${aluno?.nome}" (${cancelando.planos?.nome ?? "plano"})? As parcelas pendentes vinculadas continuam no Financeiro e devem ser tratadas por lá.` : ""}
        confirmLabel="Cancelar contrato"
        onConfirm={confirmarCancelamento}
      />
    </>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-bold">{value}</p>
    </div>
  );
}
