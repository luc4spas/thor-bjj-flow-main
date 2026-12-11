/**
 * Cadastro por link com termo digital — página pública (Fase 4).
 * Rota fora da área autenticada (/cadastro): o aluno (ou o responsável,
 * no caso de menor de idade) preenche os próprios dados e assina o
 * termo de responsabilidade pelo celular — checkbox de aceite + nome
 * digitado como assinatura, com data/hora registradas no banco.
 *
 * O envio passa pela função SECURITY DEFINER `enviar_cadastro_pendente`
 * (validação + anti-spam); a tabela não é exposta para anônimos. O
 * texto do termo exibido aqui é o mesmo enviado ao banco como snapshot
 * do que foi assinado (src/lib/portal.ts, TERMO_TEXTO).
 *
 * A recepção confere o cadastro em /app/cadastros e aprova: a aprovação
 * abre o formulário de aluno já preenchido e, ao salvar, cria o aluno e
 * guarda o termo assinado na ficha dele.
 */

import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AVISO_TERMO_REVISAO,
  FAIXA_OPCOES,
  TERMO_TEXTO,
  enviarCadastroPendente,
  idadeEm,
  maskCPF,
} from "@/lib/portal";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import logo from "@/assets/thor-logo.jpg";

export const Route = createFileRoute("/cadastro")({
  component: Cadastro,
});

function Cadastro() {
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [dataNasc, setDataNasc] = useState("");
  const [faixa, setFaixa] = useState<string>("__nenhuma__");
  const [respNome, setRespNome] = useState("");
  const [respCpf, setRespCpf] = useState("");
  const [respTel, setRespTel] = useState("");
  const [respEmail, setRespEmail] = useState("");
  const [aceite, setAceite] = useState(false);
  const [assinatura, setAssinatura] = useState("");
  const [busy, setBusy] = useState(false);
  const [enviado, setEnviado] = useState(false);

  const idade = useMemo(() => idadeEm(dataNasc || null), [dataNasc]);
  const menor = idade !== null && idade < 18;

  async function enviar() {
    if (!nome.trim()) return toast.error("Informe seu nome completo");
    if (telefone.replace(/\D/g, "").length < 10) return toast.error("Informe um telefone com DDD");
    if (menor && !respNome.trim()) {
      return toast.error("Para menores de 18 anos, informe o nome do responsável");
    }
    if (!aceite) return toast.error("É preciso aceitar o termo de responsabilidade");
    if (assinatura.trim().length < 2) {
      return toast.error("Digite seu nome completo como assinatura do termo");
    }
    setBusy(true);
    try {
      await enviarCadastroPendente({
        nome: nome.trim(),
        cpf: cpf.replace(/\D/g, "") || null,
        telefone,
        email: email.trim() || null,
        data_nascimento: dataNasc || null,
        faixa: faixa === "__nenhuma__" ? null : faixa,
        responsavel_nome: respNome.trim() || null,
        responsavel_cpf: respCpf.replace(/\D/g, "") || null,
        responsavel_telefone: respTel.trim() || null,
        responsavel_email: respEmail.trim() || null,
        assinatura_nome: assinatura.trim(),
      });
      setEnviado(true);
    } catch (e) {
      toast.error((e as Error).message ?? "Não foi possível enviar o cadastro");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 py-8 text-white">
      <div className="mx-auto w-full max-w-lg space-y-5">
        <header className="text-center">
          <img src={logo} alt="Thor BJJ CF" className="mx-auto h-20 w-20 rounded-full ring-2 ring-red-600" />
          <h1 className="mt-4 text-2xl font-bold tracking-wide">THOR BJJ CF</h1>
          <p className="text-sm text-neutral-400">Cadastro de aluno · Cabo Frio · RJ</p>
          <div className="mx-auto mt-3 h-0.5 w-24 bg-red-600" />
        </header>

        {enviado ? (
          <div className="rounded-lg border border-neutral-800 bg-neutral-900 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-green-500" />
            <h2 className="mt-3 text-lg font-bold">Cadastro enviado!</h2>
            <p className="mt-2 text-sm text-neutral-400">
              Obrigado, {nome.split(" ")[0]}! A recepção vai conferir seus dados e o termo assinado
              e entrar em contato pelo WhatsApp para confirmar sua matrícula.
            </p>
            <Button className="mt-4 bg-red-600 hover:bg-red-700" onClick={() => { setEnviado(false); setNome(""); setCpf(""); setTelefone(""); setEmail(""); setDataNasc(""); setFaixa("__nenhuma__"); setRespNome(""); setRespCpf(""); setRespTel(""); setRespEmail(""); setAceite(false); setAssinatura(""); }}>
              Fazer outro cadastro
            </Button>
          </div>
        ) : (
          <div className="rounded-lg border border-neutral-800 bg-neutral-900 p-6">
            <h2 className="text-lg font-bold">Faça seu cadastro</h2>
            <p className="mt-1 text-sm text-neutral-400">
              Preencha seus dados e assine o termo de responsabilidade. A recepção confere tudo antes de ativar sua matrícula.
            </p>

            <div className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cad-nome" className="text-neutral-300">Nome completo *</Label>
                <Input id="cad-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome" autoComplete="name" className="border-neutral-700 bg-neutral-800 text-white" />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cad-tel" className="text-neutral-300">WhatsApp (com DDD) *</Label>
                  <Input id="cad-tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(22) 99999-9999" inputMode="tel" autoComplete="tel" className="border-neutral-700 bg-neutral-800 text-white" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cad-cpf" className="text-neutral-300">CPF (opcional)</Label>
                  <Input id="cad-cpf" value={cpf} onChange={(e) => setCpf(maskCPF(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" className="border-neutral-700 bg-neutral-800 text-white" />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cad-email" className="text-neutral-300">E-mail (opcional)</Label>
                  <Input id="cad-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" autoComplete="email" className="border-neutral-700 bg-neutral-800 text-white" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cad-nasc" className="text-neutral-300">Data de nascimento</Label>
                  <Input id="cad-nasc" type="date" value={dataNasc} onChange={(e) => setDataNasc(e.target.value)} className="border-neutral-700 bg-neutral-800 text-white" />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-neutral-300">Faixa (só se você já treina)</Label>
                <Select value={faixa} onValueChange={setFaixa}>
                  <SelectTrigger className="border-neutral-700 bg-neutral-800 text-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__nenhuma__">Ainda não treino / não sei</SelectItem>
                    {FAIXA_OPCOES.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {(menor || dataNasc === "") && (
                <div className="space-y-4 rounded-md border border-neutral-700 bg-neutral-800/60 p-4">
                  <p className="text-sm font-medium">
                    Responsável {menor ? <span className="text-red-400">(obrigatório — menor de 18 anos)</span> : <span className="text-neutral-400">(para menores de 18 anos)</span>}
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="cad-resp-nome" className="text-neutral-300">Nome do responsável {menor ? "*" : ""}</Label>
                    <Input id="cad-resp-nome" value={respNome} onChange={(e) => setRespNome(e.target.value)} placeholder="Nome do pai, mãe ou responsável legal" className="border-neutral-700 bg-neutral-800 text-white" />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="cad-resp-tel" className="text-neutral-300">Telefone do responsável</Label>
                      <Input id="cad-resp-tel" value={respTel} onChange={(e) => setRespTel(e.target.value)} placeholder="(22) 99999-9999" inputMode="tel" className="border-neutral-700 bg-neutral-800 text-white" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cad-resp-cpf" className="text-neutral-300">CPF do responsável</Label>
                      <Input id="cad-resp-cpf" value={respCpf} onChange={(e) => setRespCpf(maskCPF(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" className="border-neutral-700 bg-neutral-800 text-white" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cad-resp-email" className="text-neutral-300">E-mail do responsável</Label>
                    <Input id="cad-resp-email" type="email" value={respEmail} onChange={(e) => setRespEmail(e.target.value)} placeholder="responsavel@email.com" className="border-neutral-700 bg-neutral-800 text-white" />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-neutral-300">Termo de responsabilidade *</Label>
                <div className="max-h-64 overflow-y-auto rounded-md border border-neutral-700 bg-neutral-950 p-4 text-sm whitespace-pre-line text-neutral-200">
                  {TERMO_TEXTO}
                </div>
                <p className="flex items-start gap-1.5 text-xs text-amber-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {AVISO_TERMO_REVISAO}
                </p>
              </div>

              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <Checkbox checked={aceite} onCheckedChange={(v) => setAceite(v === true)} className="mt-0.5 border-neutral-500" />
                <span>Li o termo de responsabilidade e concordo com ele. *</span>
              </label>

              <div className="space-y-1.5">
                <Label htmlFor="cad-assinatura" className="text-neutral-300">
                  Assinatura — digite seu nome completo {menor ? "(o responsável assina pelo menor)" : ""} *
                </Label>
                <Input
                  id="cad-assinatura"
                  value={assinatura}
                  onChange={(e) => setAssinatura(e.target.value)}
                  placeholder="Seu nome completo, como assinatura"
                  className="border-neutral-700 bg-neutral-800 text-white"
                />
                <p className="text-xs text-neutral-500">
                  A assinatura digitada, a data e a hora do envio ficam registradas junto com o termo.
                </p>
              </div>

              <Button className="w-full bg-red-600 text-white hover:bg-red-700" onClick={enviar} disabled={busy}>
                {busy ? "Enviando…" : "Enviar cadastro e assinar o termo"}
              </Button>
              <p className="text-center text-xs text-neutral-500">
                Seus dados serão usados apenas para o seu cadastro na academia.
              </p>
            </div>
          </div>
        )}

        <p className="text-center text-xs text-neutral-500">
          Já é aluno? <Link to="/portal" className="font-medium text-red-400 underline">Entrar no portal do aluno</Link>
        </p>
      </div>
    </div>
  );
}
