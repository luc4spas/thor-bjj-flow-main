/**
 * Interruptor de renovação automática por contrato — Thor BJJ Flow
 * (acréscimo à cobrança recorrente de 11/12/2026).
 *
 * Liga/desliga `contratos.renovacao_automatica` com confirmação explicando
 * o efeito, e atualiza a tela na hora. Usado na tela de Contratos e na
 * ficha do aluno (bloco do contrato ativo).
 *
 * Efeito da mudança:
 * - Desligar: o sistema para de gerar as cobranças dos próximos meses. A
 *   parcela do mês corrente, se já gerada, continua devida no Financeiro.
 * - Ligar: o sistema volta a gerar a próxima cobrança 7 dias antes do
 *   vencimento. Se o contrato tinha prazo, ele deixa de terminar na
 *   data_fim e passa a valer até ser cancelado.
 */

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { fmtDate } from "@/lib/format";
import { toast } from "sonner";

interface Props {
  contratoId: string;
  renovacao: boolean;
  alunoNome: string;
  planoNome: string;
  /** Data de fim do contrato com prazo (para avisar que ligar remove o fim). */
  dataFim?: string | null;
  disabled?: boolean;
  disabledReason?: string;
  /** Chamado após salvar, para invalidar queries que o componente não conhece. */
  onChanged?: () => void;
}

export function RenovacaoToggle({
  contratoId, renovacao, alunoNome, planoNome, dataFim,
  disabled, disabledReason, onChanged,
}: Props) {
  const qc = useQueryClient();
  const [pendente, setPendente] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);

  function pedir(v: boolean) {
    if (disabled || salvando || v === renovacao) return;
    setPendente(v);
  }

  async function confirmar() {
    if (pendente === null) return;
    setSalvando(true);
    const { error } = await supabase
      .from("contratos")
      .update({ renovacao_automatica: pendente })
      .eq("id", contratoId);
    setSalvando(false);
    setPendente(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      pendente
        ? "Renovação automática ligada — a próxima cobrança será gerada 7 dias antes do vencimento"
        : "Renovação automática desligada — nenhuma cobrança nova será gerada",
    );
    qc.invalidateQueries({ queryKey: ["contratos-list"] });
    qc.invalidateQueries({ queryKey: ["contratos-ultimas-parcelas"] });
    qc.invalidateQueries({ queryKey: ["dash-contratos"] });
    qc.invalidateQueries({ queryKey: ["alunos-list"] });
    qc.invalidateQueries({ queryKey: ["transacoes"] });
    onChanged?.();
  }

  const ligando = pendente === true;
  const descricao = ligando
    ? `Ligar a renovação automática do contrato de "${alunoNome}" (${planoNome})? O sistema volta a gerar a próxima cobrança 7 dias antes do vencimento.${!renovacao && dataFim ? ` O contrato deixará de terminar em ${fmtDate(dataFim)} e passará a valer até ser cancelado.` : ""}`
    : `Desligar a renovação automática do contrato de "${alunoNome}" (${planoNome})? O sistema para de gerar as cobranças dos próximos meses. A parcela do mês corrente, se já gerada, continua devida no Financeiro.`;

  return (
    <div className="flex items-center gap-2" title={disabled ? disabledReason : undefined}>
      <Switch
        checked={renovacao}
        disabled={disabled || salvando}
        onCheckedChange={pedir}
        aria-label={`Renovação automática do contrato de ${alunoNome}`}
      />
      <span className="text-xs text-muted-foreground">
        {renovacao ? "Renovação ligada" : "Renovação desligada"}
      </span>
      <ConfirmDialog
        open={pendente !== null}
        onOpenChange={(v) => { if (!v) setPendente(null); }}
        title={ligando ? "Ligar renovação automática" : "Desligar renovação automática"}
        description={descricao}
        confirmLabel={ligando ? "Ligar renovação" : "Desligar renovação"}
        destructive={!ligando}
        onConfirm={confirmar}
      />
    </div>
  );
}
