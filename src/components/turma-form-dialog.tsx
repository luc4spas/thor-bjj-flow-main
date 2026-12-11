/**
 * Criar / editar turma — Thor BJJ Flow (Fase 4, item 7).
 * Nome, professor, dias da semana, horário de início e fim, capacidade
 * máxima (opcional, para a lotação) e ativa/inativa.
 */

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { dbFase4, DIAS_SEMANA, type Turma, type TurmaInsert } from "@/lib/turmas";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
  /** Turma em edição; null = nova turma. */
  turma: Turma | null;
}

export function TurmaFormDialog({ open, onOpenChange, onSaved, turma }: Props) {
  const [nome, setNome] = useState("");
  const [professor, setProfessor] = useState("");
  const [dias, setDias] = useState<string[]>([]);
  const [horaInicio, setHoraInicio] = useState("");
  const [horaFim, setHoraFim] = useState("");
  const [capacidade, setCapacidade] = useState("");
  const [ativa, setAtiva] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNome(turma?.nome ?? "");
    setProfessor(turma?.professor ?? "");
    setDias(turma?.dias_semana ?? []);
    setHoraInicio(turma?.horario_inicio?.slice(0, 5) ?? "");
    setHoraFim(turma?.horario_fim?.slice(0, 5) ?? "");
    setCapacidade(turma?.capacidade_maxima ? String(turma.capacidade_maxima) : "");
    setAtiva(turma?.ativa ?? true);
  }, [open, turma]);

  function toggleDia(codigo: string) {
    setDias((atual) =>
      atual.includes(codigo) ? atual.filter((d) => d !== codigo) : [...atual, codigo],
    );
  }

  async function salvar() {
    if (!nome.trim()) return toast.error("Informe o nome da turma");
    if (horaInicio && horaFim && horaFim <= horaInicio) {
      return toast.error("O horário de fim precisa ser depois do início");
    }
    const cap = capacidade.trim() === "" ? null : Number(capacidade);
    if (cap !== null && (!Number.isInteger(cap) || cap <= 0)) {
      return toast.error("Capacidade máxima precisa ser um número inteiro maior que zero");
    }
    const payload: TurmaInsert = {
      nome: nome.trim(),
      professor: professor.trim() || null,
      dias_semana: dias,
      horario_inicio: horaInicio || null,
      horario_fim: horaFim || null,
      capacidade_maxima: cap,
      ativa,
    };
    setBusy(true);
    const { error } = turma
      ? await dbFase4.from("turmas").update(payload).eq("id", turma.id)
      : await dbFase4.from("turmas").insert(payload);
    setBusy(false);
    if (error) {
      // Nome repetido entre turmas ativas (índice único da migration).
      if (error.message.includes("turmas_nome_ativo_unique")) {
        toast.error("Já existe uma turma ativa com esse nome");
      } else {
        toast.error(error.message);
      }
      return;
    }
    toast.success(turma ? "Turma atualizada" : "Turma criada");
    onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{turma ? `Editar turma — ${turma.nome}` : "Nova turma"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Nome *</Label>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Kids, Iniciante, No-Gi, Competição" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Professor</Label>
              <Input value={professor} onChange={(e) => setProfessor(e.target.value)} placeholder="Quem ministra a turma" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Dias da semana</Label>
            <div className="flex flex-wrap gap-2">
              {DIAS_SEMANA.map((d) => {
                const on = dias.includes(d.codigo);
                return (
                  <Button
                    key={d.codigo}
                    type="button"
                    size="sm"
                    variant={on ? "default" : "outline"}
                    onClick={() => toggleDia(d.codigo)}
                    title={d.completo}
                  >
                    {d.label}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Início</Label>
              <Input type="time" value={horaInicio} onChange={(e) => setHoraInicio(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Fim</Label>
              <Input type="time" value={horaFim} onChange={(e) => setHoraFim(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Capacidade máx. (opcional)</Label>
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                value={capacidade}
                onChange={(e) => setCapacidade(e.target.value)}
                placeholder="Ex.: 30"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Sem capacidade máxima, a lotação mostra só o número de alunos vinculados.
          </p>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Turma ativa</p>
              <p className="text-xs text-muted-foreground">Turma inativa não aparece na grade nem recebe novos alunos.</p>
            </div>
            <Switch checked={ativa} onCheckedChange={setAtiva} aria-label="Turma ativa" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={salvar} disabled={busy}>{turma ? "Salvar alterações" : "Criar turma"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
