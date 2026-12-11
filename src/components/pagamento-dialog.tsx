/**
 * Diálogo de baixa de pagamento — compartilhado (Fase 2).
 * Extraído de app.financeiro.tsx para ser reutilizado na ficha do aluno:
 * uma única ação "Pagar"/"Baixar" por lançamento, sempre com forma de
 * pagamento e data.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fmtBRL } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

export type FormaPagamento =
  | "dinheiro" | "pix" | "cartao_credito" | "cartao_debito"
  | "boleto" | "transferencia" | "outro";

export const FORMAS_PAGAMENTO: { value: FormaPagamento; label: string }[] = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "PIX" },
  { value: "cartao_credito", label: "Cartão de Crédito" },
  { value: "cartao_debito", label: "Cartão de Débito" },
  { value: "boleto", label: "Boleto" },
  { value: "transferencia", label: "Transferência" },
  { value: "outro", label: "Outro" },
];

export function formaLabel(v?: string | null) {
  if (!v) return "—";
  return FORMAS_PAGAMENTO.find((f) => f.value === v)?.label ?? v;
}

export interface TransacaoPagamento {
  id: string;
  descricao: string | null;
  categoria: string;
  valor: number;
  forma_pagamento: FormaPagamento | null;
}

export function PagamentoDialog({
  transacao, onOpenChange, onSaved,
}: {
  transacao: TransacaoPagamento | null;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [forma, setForma] = useState<FormaPagamento>("pix");
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (transacao) {
      setForma((transacao.forma_pagamento as FormaPagamento) ?? "pix");
      setData(new Date().toISOString().slice(0, 10));
    }
  }, [transacao]);

  async function confirmar() {
    if (!transacao) return;
    setBusy(true);
    const { error } = await supabase.from("transacoes").update({
      status: "pago", data_pagamento: data, forma_pagamento: forma,
    }).eq("id", transacao.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Pagamento registrado!");
    onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={!!transacao} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar Pagamento</DialogTitle>
        </DialogHeader>
        {transacao && (
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Descrição</span><span>{transacao.descricao ?? transacao.categoria}</span></div>
              <div className="flex justify-between font-medium"><span className="text-muted-foreground">Valor</span><span>{fmtBRL(transacao.valor)}</span></div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Forma de Pagamento</Label>
              <Select value={forma} onValueChange={(v) => setForma(v as FormaPagamento)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {FORMAS_PAGAMENTO.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Data do Pagamento</Label>
              <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={confirmar} disabled={busy}>{busy ? "Salvando…" : "Confirmar Pagamento"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
