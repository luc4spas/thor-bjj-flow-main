/**
 * Registrar contato de retenção (Fase 3, item 1).
 * Salva na tabela `contatos_retencao` o contato feito com o aluno que
 * sumiu — WhatsApp, ligação ou presencial — com observação opcional.
 * O registro aparece no alerta do Dashboard como "último contato".
 */

import { useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
  alunoId: string | null;
  alunoNome?: string;
}

export function RegistrarContatoDialog({ open, onOpenChange, onSaved, alunoId, alunoNome }: Props) {
  const [canal, setCanal] = useState("whatsapp");
  const [observacao, setObservacao] = useState("");
  const [busy, setBusy] = useState(false);

  async function salvar() {
    if (!alunoId) return;
    setBusy(true);
    const { error } = await supabase.from("contatos_retencao").insert({
      id_aluno: alunoId,
      canal,
      observacao: observacao.trim() || null,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Contato registrado");
    setObservacao("");
    setCanal("whatsapp");
    onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar contato — {alunoNome ?? "aluno"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Como você falou com o aluno?</Label>
            <Select value={canal} onValueChange={setCanal}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
                <SelectItem value="ligacao">Ligação</SelectItem>
                <SelectItem value="presencial">Presencial</SelectItem>
                <SelectItem value="outro">Outro</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Observação (opcional)</Label>
            <Textarea
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Ex.: disse que volta na segunda; pediu para trocar o horário…"
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={salvar} disabled={busy}>Salvar contato</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
