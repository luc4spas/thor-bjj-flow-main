import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { fmtBRL, fmtDate } from "@/lib/format";

export interface ContratoParaRenovar {
  id: string;
  id_aluno: string;
  data_fim: string;
  dia_vencimento: number;
  valor_total: number;
  alunoNome: string;
  planoNome: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
  contrato: ContratoParaRenovar | null;
}

/** Soma N meses a uma data ISO (yyyy-mm-dd) e devolve ISO. */
function addMeses(iso: string, meses: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setMonth(d.getMonth() + meses);
  return d.toISOString().slice(0, 10);
}

/**
 * Renovar contrato com prazo: encerra o contrato atual (a parcela do mês
 * corrente já gerada permanece devida) e cria a continuidade como
 * contrato MENSAL CONTÍNUO (renovacao_automatica): todo mês nasce uma
 * cobrança nova até o cancelamento. O trigger do banco gera a primeira
 * parcela do novo contrato na criação.
 */
export function RenovarContratoDialog({ open, onOpenChange, onSaved, contrato }: Props) {
  const [busy, setBusy] = useState(false);
  const [planoId, setPlanoId] = useState("");
  const [dataInicio, setDataInicio] = useState("");
  const [valor, setValor] = useState("");
  const [diaVenc, setDiaVenc] = useState("10");

  const { data: planos } = useQuery({
    queryKey: ["planos-mensais"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("planos")
        .select("id,nome,duracao_meses,valor_padrao,cobranca")
        .eq("duracao_meses", 1)
        .eq("ativo", true)
        .order("valor_padrao");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; nome: string; duracao_meses: number; valor_padrao: number; cobranca: string }>;
    },
  });

  const plano = planos?.find((p) => p.id === planoId);

  // Sugestão inicial: início no dia seguinte ao fim do contrato atual (ou
  // hoje, se o fim já passou), plano mensal de valor mais próximo ao valor
  // mensal atual e mesmo dia de vencimento.
  useEffect(() => {
    if (!open || !contrato) return;
    const hoje = new Date().toISOString().slice(0, 10);
    let inicio: string;
    if (contrato.data_fim >= hoje) {
      const d = new Date(contrato.data_fim + "T00:00:00");
      d.setDate(d.getDate() + 1);
      inicio = d.toISOString().slice(0, 10);
    } else {
      inicio = hoje;
    }
    setDataInicio(inicio);
    setDiaVenc(String(contrato.dia_vencimento));
    setPlanoId("");
    setValor("");
  }, [open, contrato]);

  // Quando os planos carregam, pré-seleciona o mensal de valor mais
  // próximo ao valor mensal do contrato atual.
  const planoSugeridoId = useMemo(() => {
    if (!planos?.length || !contrato) return "";
    const atual = Number(contrato.valor_total) || 0;
    let melhor = planos[0];
    for (const p of planos) {
      if (Math.abs(Number(p.valor_padrao) - atual) < Math.abs(Number(melhor.valor_padrao) - atual)) melhor = p;
    }
    return melhor.id;
  }, [planos, contrato]);

  useEffect(() => {
    if (open && planoSugeridoId && !planoId) {
      setPlanoId(planoSugeridoId);
      const p = planos?.find((x) => x.id === planoSugeridoId);
      if (p) setValor(String(p.valor_padrao));
    }
  }, [open, planoSugeridoId, planoId, planos]);

  useEffect(() => {
    if (plano && !valor) setValor(String(plano.valor_padrao));
  }, [plano, valor]);

  async function salvar() {
    if (!contrato) return;
    if (!planoId) return toast.error("Selecione o plano mensal da renovação");
    if (!valor) return toast.error("Informe o valor mensal");
    if (!dataInicio) return toast.error("Informe a data de início");

    setBusy(true);
    try {
      const hoje = new Date().toISOString().slice(0, 10);
      // 1. Encerra o contrato atual — as parcelas já geradas permanecem.
      const { error: eCancel } = await supabase.from("contratos")
        .update({ status: "cancelado", data_cancelamento: hoje })
        .eq("id", contrato.id);
      if (eCancel) throw eCancel;

      // 2. Cria a continuidade como contrato mensal contínuo.
      const { error: eNovo } = await supabase.from("contratos").insert({
        id_aluno: contrato.id_aluno,
        id_plano: planoId,
        data_inicio: dataInicio,
        data_fim: addMeses(dataInicio, 1),
        valor_total: Number(valor),
        dia_vencimento: Number(diaVenc),
        status: "ativo",
        renovacao_automatica: true,
      });
      if (eNovo) throw eNovo;

      toast.success("Contrato renovado como mensal contínuo — a primeira parcela já foi gerada");
      onSaved();
      onOpenChange(false);
    } catch (e: unknown) {
      toast.error((e as Error).message ?? "Erro ao renovar contrato");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-lg">
        <DialogHeader>
          <DialogTitle>Renovar contrato{contrato ? ` — ${contrato.alunoNome}` : ""}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {contrato && (
            <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
              <div><b>Contrato atual:</b> {contrato.planoNome} · término em {fmtDate(contrato.data_fim)}</div>
              <div>
                A renovação encerra este contrato e cria um <b>contrato mensal contínuo</b>:
                todo mês nasce uma cobrança nova até o cancelamento. As parcelas já geradas
                do contrato atual permanecem devidas.
              </div>
            </div>
          )}

          {planos?.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum plano mensal (1 mês) cadastrado. Cadastre um plano de 1 mês em
              Configurações para renovar como contrato contínuo.
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Plano mensal da renovação *</Label>
                <Select value={planoId} onValueChange={(v) => { setPlanoId(v); setValor(""); }}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {planos?.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nome} — {fmtBRL(p.valor_padrao)}/mês{p.cobranca === "a_vista" ? " (à vista)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Data início</Label>
                  <Input type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Valor mensal *</Label>
                  <Input type="number" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Vencimento</Label>
                  <Select value={diaVenc} onValueChange={setDiaVenc}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["10", "20", "30"].map((d) => <SelectItem key={d} value={d}>Dia {d}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {plano && dataInicio && (
                <p className="text-xs text-muted-foreground">
                  A primeira cobrança vence no dia {diaVenc} do mês de início (ou no mês
                  seguinte, se esse dia já passou) — depois, uma cobrança nova todo mês,
                  sempre no dia {diaVenc}, até o cancelamento.
                </p>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={salvar} disabled={busy || !planos?.length}>{busy ? "Salvando…" : "Renovar contrato"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
