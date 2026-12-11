/**
 * Parcelas de um contrato (Fase 3, item 2 — ação rápida "Ver parcelas").
 * Lista as transações de mensalidade do contrato com vencimento,
 * competência, valor, status e data de pagamento, com totais.
 */

import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { fmtBRL, fmtDate } from "@/lib/format";
import { TableSkeletonRows, EmptyState } from "@/components/ui-states";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contratoId: string | null;
  alunoNome?: string;
  planoNome?: string;
}

export function ContratoParcelasDialog({ open, onOpenChange, contratoId, alunoNome, planoNome }: Props) {
  const { data: parcelas, isLoading } = useQuery({
    queryKey: ["contrato-parcelas", contratoId],
    enabled: !!contratoId && open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transacoes")
        .select("id,valor,status,data_vencimento,data_pagamento,competencia,descricao")
        .eq("id_contrato", contratoId!)
        .eq("tipo", "receita")
        .order("data_vencimento", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const pagas = (parcelas ?? []).filter((p) => p.status === "pago");
  const totalPago = pagas.reduce((s, p) => s + Number(p.valor), 0);
  const totalPendente = (parcelas ?? []).filter((p) => p.status === "pendente").reduce((s, p) => s + Number(p.valor), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Parcelas — {alunoNome ?? "contrato"}{planoNome ? ` · ${planoNome}` : ""}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <TableSkeletonRows rows={5} cols={5} />
        ) : (parcelas ?? []).length === 0 ? (
          <EmptyState
            title="Nenhuma parcela gerada para este contrato."
            hint="Contratos contínuos geram a próxima parcela 7 dias antes do vencimento; contratos com prazo geram as parcelas do período todo."
          />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Pagas</p>
                <p className="mt-1 font-bold text-success">{fmtBRL(totalPago)}</p>
                <p className="text-xs text-muted-foreground">{pagas.length} parcela(s)</p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Pendentes</p>
                <p className="mt-1 font-bold">{fmtBRL(totalPendente)}</p>
                <p className="text-xs text-muted-foreground">{(parcelas ?? []).length - pagas.length} parcela(s)</p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Total</p>
                <p className="mt-1 font-bold">{fmtBRL(totalPago + totalPendente)}</p>
                <p className="text-xs text-muted-foreground">{parcelas?.length} parcela(s)</p>
              </div>
            </div>
            <div className="overflow-hidden rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Competência</th>
                    <th className="px-3 py-2">Vencimento</th>
                    <th className="px-3 py-2">Valor</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Pagamento</th>
                  </tr>
                </thead>
                <tbody>
                  {parcelas!.map((p) => (
                    <tr key={p.id} className="border-t border-border">
                      <td className="px-3 py-2">{p.competencia ?? "—"}</td>
                      <td className="px-3 py-2">{fmtDate(p.data_vencimento)}</td>
                      <td className="px-3 py-2 font-medium">{fmtBRL(p.valor)}</td>
                      <td className="px-3 py-2">
                        <span className={[
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          p.status === "pago" ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
                        ].join(" ")}>
                          {p.status === "pago" ? "Pago" : "Pendente"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{p.data_pagamento ? fmtDate(p.data_pagamento) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
