/**
 * Aula experimental — página pública (Fase 3, item 4).
 * Rota fora da área autenticada (/experimental): qualquer visitante pede
 * uma aula experimental pelo celular. O pedido é gravado pela função
 * `solicitar_aula_experimental` (SECURITY DEFINER, com validação e
 * anti-spam) — a tabela não é exposta para anônimos.
 *
 * Não há grade oficial de turmas/horários cadastrada no sistema (decisão
 * pendente, ver plano), por isso o formulário pede a turma de interesse
 * e o turno preferido; o horário exato é confirmado pela academia no
 * contato de retorno.
 */

import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import logo from "@/assets/thor-logo.jpg";

export const Route = createFileRoute("/experimental")({
  component: Experimental,
});

const TURMAS = ["Kids", "Iniciante", "Adulto", "No-Gi", "Competição", "Não sei ainda"] as const;
const TURNOS = ["Manhã", "Tarde", "Noite"] as const;

function Experimental() {
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [dataNasc, setDataNasc] = useState("");
  const [turma, setTurma] = useState<string>("Não sei ainda");
  const [dia, setDia] = useState("");
  const [turno, setTurno] = useState<string>("Noite");
  const [mensagem, setMensagem] = useState("");
  const [busy, setBusy] = useState(false);
  const [enviado, setEnviado] = useState(false);

  const hoje = new Date().toISOString().slice(0, 10);

  async function enviar() {
    if (!nome.trim()) return toast.error("Informe seu nome");
    const digitos = telefone.replace(/\D/g, "");
    if (digitos.length < 10) return toast.error("Informe um telefone com DDD");
    setBusy(true);
    const { error } = await (supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
    }).rpc("solicitar_aula_experimental", {
      p_nome: nome.trim(),
      p_telefone: telefone,
      p_email: email.trim() || null,
      p_data_nascimento: dataNasc || null,
      p_turma_interesse: turma,
      p_dia_preferido: dia || null,
      p_horario_preferido: turno,
      p_mensagem: mensagem.trim() || null,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setEnviado(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <header className="text-center">
          <img src={logo} alt="Thor BJJ CF" className="mx-auto h-20 w-20 rounded-full ring-2 ring-primary/40" />
          <h1 className="mt-4 text-2xl font-bold">THOR BJJ CF</h1>
          <p className="text-sm text-muted-foreground">Cabo Frio · RJ · Brazilian Jiu-Jitsu · Desde 2009</p>
        </header>

        {enviado ? (
          <div className="rounded-lg border bg-card p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
            <h2 className="mt-3 text-lg font-bold">Pedido recebido!</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Obrigado, {nome.split(" ")[0]}! A academia vai entrar em contato pelo WhatsApp para confirmar
              o dia e o horário da sua aula experimental. Qualquer dúvida, chama a gente no WhatsApp.
            </p>
            <Button className="mt-4" onClick={() => { setEnviado(false); setNome(""); setTelefone(""); setEmail(""); setDataNasc(""); setDia(""); setMensagem(""); }}>
              Fazer outro pedido
            </Button>
          </div>
        ) : (
          <div className="rounded-lg border bg-card p-6">
            <h2 className="text-lg font-bold">Agende sua aula experimental</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Preencha seus dados e escolha o melhor dia. A aula experimental é gratuita e sem compromisso.
            </p>
            <div className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="exp-nome">Nome completo *</Label>
                <Input id="exp-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome" autoComplete="name" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-tel">WhatsApp (com DDD) *</Label>
                  <Input id="exp-tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(22) 99999-9999" inputMode="tel" autoComplete="tel" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="exp-email">E-mail (opcional)</Label>
                  <Input id="exp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" autoComplete="email" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-nasc">Data de nascimento (opcional)</Label>
                  <Input id="exp-nasc" type="date" value={dataNasc} onChange={(e) => setDataNasc(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Turma de interesse</Label>
                  <Select value={turma} onValueChange={setTurma}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TURMAS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-dia">Dia preferido (opcional)</Label>
                  <Input id="exp-dia" type="date" min={hoje} value={dia} onChange={(e) => setDia(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Turno preferido</Label>
                  <Select value={turno} onValueChange={setTurno}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TURNOS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="exp-msg">Mensagem (opcional)</Label>
                <Textarea id="exp-msg" value={mensagem} onChange={(e) => setMensagem(e.target.value)} placeholder="Conte um pouco sobre você: já treinou antes? Tem alguma dúvida?" rows={3} />
              </div>
              <Button className="w-full" onClick={enviar} disabled={busy}>
                {busy ? "Enviando…" : "Quero agendar minha aula experimental"}
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Seus dados serão usados apenas para agendar e confirmar sua aula.
              </p>
            </div>
          </div>
        )}

        <p className="text-center text-xs text-muted-foreground">
          Já é aluno? <Link to="/login" className="font-medium text-primary underline">Entrar no sistema</Link>
        </p>
      </div>
    </div>
  );
}
