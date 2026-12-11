/**
 * Histórico de contratos de um aluno (Fase 3, item 2).
 * Todos os contratos do aluno — ativos, renovados e cancelados — em ordem
 * de início, com plano, período, valor mensal, status e renovação.
 */

import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { fmtBRL, fmtDate } from "@/lib/format";
import { valorMensalContrato } from "@/lib/metricas";
import { TableSkeletonRows, EmptyState } from "@/components/ui-states";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  alunoId: string | null;
  alunoNome?: string;
}

export function ContratoHistoricoDialog({ open, onOpenChange, alunoId, alunoNome }: Props) {
  const { data: contratos, isLoading } = useQuery({
    queryKey: ["contrato-historico", alunoId],
    enabled: !!alunoId && open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contratos")
        .select("id,status,data_inicio,data_fim,dia_vencimento,valor_total,renovacao_automatica,data_cancelamento,planos(nome,duracao_meses)")
        .eq("id_aluno", alunoId!)
        .order("data_inicio", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Histórico de contratos — {alunoNome ?? "aluno"}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <TableSkeletonRows rows={4} cols={4} />
        ) : (contratos ?? []).length === 0 ? (
          <EmptyState title="Nenhum contrato para este aluno." hint="Contratos são criados ao cadastrar o aluno ou trocar o plano." />
        ) : (
          <div className="overflow-hidden rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Plano</th>
                  <th className="px-3 py-2">Período</th>
                  <th className="px-3 py-2">Valor mensal</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {contratos!.map((c: any) => {
                  const hoje = new Date().toISOString().slice(0, 10);
                  const vencido = c.status === "ativo" && !c.renovacao_automatica && c.data_fim < hoje;
                  const mensal = valorMensalContrato({
                    valor_total: c.valor_total,
                    duracao_meses: c.planos?.duracao_meses ?? 1,
                    status: c.status,
                    data_fim: c.data_fim,
                    renovacao_automatica: c.renovacao_automatica,
                  });
                  return (
                    <tr key={c.id} className="border-t border-border">
                      <td className="px-3 py-2 font-medium">
                        {c.planos?.nome ?? "—"}
                        {c.renovacao_automatica && (
                          <span className="mt-1 block w-fit rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
                            Renovação automática
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {fmtDate(c.data_inicio)} — {c.renovacao_automatica ? "contínuo" : fmtDate(c.data_fim)}
                        <span className="block text-xs text-muted-foreground">dia {c.dia_vencimento} de cada mês</span>
                      </td>
                      <td className="px-3 py-2 font-medium">{fmtBRL(mensal)}</td>
                      <td className="px-3 py-2">
                        <span className={[
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          c.status === "ativo" && !vencido ? "bg-success/15 text-success"
                          : c.status === "ativo" ? "bg-warning/15 text-warning"
                          : "bg-muted text-muted-foreground",
                        ].join(" ")}>
                          {c.status === "ativo" ? (vencido ? "Ativo · vencido" : "Ativo") : "Cancelado"}
                        </span>
                        {c.status === "cancelado" && c.data_cancelamento && (
                          <span className="block text-xs text-muted-foreground">em {fmtDate(c.data_cancelamento)}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
