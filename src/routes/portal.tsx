/**
 * Portal do aluno — página pública (Fase 4, visual moderno).
 * Rota fora da área autenticada (/portal): o aluno (ou o responsável,
 * no caso dos kids) entra com matrícula + telefone ou CPF cadastrado.
 *
 * Acesso seguro, sem login no Auth e sem senha: a verificação passa
 * pela função SECURITY DEFINER `portal_verificar`, que cria uma sessão
 * efêmera de 12h e devolve um token aleatório. O token vive só no React
 * state desta página — nunca em localStorage, nunca na URL — e os dados
 * vêm da função `portal_dados`, que só devolve os dados do próprio
 * aluno. Ao sair (ou fechar a aba), a sessão morre.
 *
 * Conteúdo: frequência do mês (checkins da catraca), próxima
 * mensalidade (transacoes do contrato ativo), Pix copia-e-cola com a
 * chave de configuracoes_academia, faixa e tempo de treino, WhatsApp
 * da academia e termo assinado.
 */

import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FaixaBelt } from "@/components/faixa-belt";
import { TermoDialog, type TermoAssinado } from "@/components/termo-dialog";
import { fmtBRL, fmtDate } from "@/lib/format";
import { lojaVitrine, tipoProdutoLabel, type VitrineProduto } from "@/lib/loja";
import {
  atualizarPerfil,
  portalDados,
  portalEncerrar,
  portalVerificar,
  salvarFotoPerfil,
  soDigitos,
  tempoTreinoTexto,
  uploadFotoPerfil,
  type PortalDados,
  type PortalSessao,
} from "@/lib/portal";
import {
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Home,
  LogOut,
  MessageCircle,
  Pencil,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import logo from "@/assets/thor-logo.jpg";

export const Route = createFileRoute("/portal")({
  component: Portal,
});

const DIAS_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0] ?? nome;
}

/** Link wa.me a partir do WhatsApp cadastrado (aceita com ou sem DDI). */
function linkWhatsApp(numero: string, nome: string, matricula: number) {
  const digitos = soDigitos(numero);
  const comDDI = digitos.length <= 11 ? `55${digitos}` : digitos;
  const texto = encodeURIComponent(`Olá! Sou ${primeiroNome(nome)}, matrícula ${matricula}.`);
  return `https://wa.me/${comDDI}?text=${texto}`;
}

function Portal() {
  const [matricula, setMatricula] = useState("");
  const [segredo, setSegredo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sessao, setSessao] = useState<PortalSessao | null>(null);
  const [dados, setDados] = useState<PortalDados | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [vitrine, setVitrine] = useState<VitrineProduto[] | null>(null);
  const [termoAberto, setTermoAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [telEdit, setTelEdit] = useState("");
  const [emailEdit, setEmailEdit] = useState("");
  const [salvandoPerfil, setSalvandoPerfil] = useState(false);
  const [trocandoFoto, setTrocandoFoto] = useState(false);
  const inputFotoRef = useRef<HTMLInputElement>(null);

  // Vitrine pública da loja (produtos ativos + preços). Carrega na
  // abertura da página, sem login: é só leitura, sem compra pelo portal.
  useEffect(() => {
    let ativo = true;
    lojaVitrine()
      .then((v) => { if (ativo) setVitrine(v); })
      .catch(() => { if (ativo) setVitrine([]); });
    return () => { ativo = false; };
  }, []);

  async function entrar() {
    const m = Number(matricula);
    if (!m || m <= 0) return toast.error("Informe sua matrícula (só números)");
    if (segredo.replace(/\D/g, "").length < 10) {
      return toast.error("Informe o telefone com DDD ou o CPF cadastrado");
    }
    setBusy(true);
    try {
      const s = await portalVerificar(m, segredo);
      setSessao(s);
      setCarregando(true);
      const d = await portalDados(s);
      setDados(d);
    } catch (e) {
      toast.error((e as Error).message ?? "Não foi possível entrar");
    } finally {
      setBusy(false);
      setCarregando(false);
    }
  }

  async function sair() {
    if (sessao) {
      try {
        await portalEncerrar(sessao);
      } catch {
        /* sessão já expirou no banco — só limpa a tela */
      }
    }
    setSessao(null);
    setDados(null);
    setSegredo("");
  }

  async function copiarPix() {
    if (!dados?.chave_pix) return;
    try {
      await navigator.clipboard.writeText(dados.chave_pix);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
      toast.success("Chave Pix copiada");
    } catch {
      toast.error("Não foi possível copiar — copie manualmente");
    }
  }

  async function trocarFoto(file: File) {
    if (!sessao || !dados) return;
    setTrocandoFoto(true);
    try {
      const url = await uploadFotoPerfil(sessao.matricula, file);
      await salvarFotoPerfil(sessao, url);
      setDados({ ...dados, foto_url: url });
      toast.success("Foto atualizada");
    } catch (e) {
      toast.error((e as Error).message ?? "Não foi possível trocar a foto");
    } finally {
      setTrocandoFoto(false);
    }
  }

  function abrirEdicao() {
    if (!dados) return;
    setTelEdit(dados.telefone ?? "");
    setEmailEdit(dados.email ?? "");
    setEditando(true);
  }

  async function salvarEdicao() {
    if (!sessao || !dados) return;
    if (soDigitos(telEdit).length < 10) {
      return toast.error("Informe um telefone com DDD válido");
    }
    setSalvandoPerfil(true);
    try {
      const atualizado = await atualizarPerfil(sessao, telEdit, emailEdit);
      setDados({ ...dados, telefone: atualizado.telefone, email: atualizado.email });
      setEditando(false);
      toast.success("Dados atualizados");
    } catch (e) {
      toast.error((e as Error).message ?? "Não foi possível salvar");
    } finally {
      setSalvandoPerfil(false);
    }
  }

  function rolarPara(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const diasTreino = useMemo(
    () => new Set((dados?.frequencia_mes.datas ?? []).map((d) => d.slice(0, 10))),
    [dados],
  );

  const calendario = useMemo(() => {
    const hoje = new Date();
    const ano = hoje.getFullYear();
    const mes = hoje.getMonth();
    const diasNoMes = new Date(ano, mes + 1, 0).getDate();
    const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
    const hojeISO = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
    const nomeMes = new Date(ano, mes, 1).toLocaleString("pt-BR", { month: "long", year: "numeric" });
    const dias = Array.from({ length: diasNoMes }).map((_, i) => {
      const dia = i + 1;
      const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
      return {
        dia,
        iso,
        treinou: diasTreino.has(iso),
        hoje: iso === hojeISO,
        futuro: iso > hojeISO,
      };
    });
    return { nomeMes: nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1), primeiroDiaSemana, dias };
  }, [diasTreino]);

  const prox = dados?.proxima_mensalidade ?? null;

  const termoAssinado: TermoAssinado | null =
    dados?.termo
      ? {
          alunoNome: dados.nome,
          textoTermo: dados.termo.texto_termo,
          termoVersao: dados.termo.termo_versao,
          assinaturaNome: dados.termo.assinatura_nome,
          dataAssinatura: dados.termo.data_assinatura,
        }
      : null;

  const logado = !!sessao && !!dados;

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Topo fixo estilo app */}
      <header className="sticky top-0 z-20 border-b border-neutral-800/80 bg-black/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-lg items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <img src={logo} alt="Thor BJJ CF" className="h-9 w-9 rounded-full object-cover ring-1 ring-red-600" />
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-wide">THOR BJJ CF</p>
              <p className="text-[11px] text-neutral-400">Portal do aluno</p>
            </div>
          </div>
          {logado && (
            <Button variant="ghost" size="sm" onClick={sair} className="text-neutral-300 hover:text-white">
              <LogOut className="mr-1 h-4 w-4" /> Sair
            </Button>
          )}
        </div>
      </header>

      <div id="inicio" className="mx-auto w-full max-w-lg space-y-4 px-4 pb-28 pt-5">
        {!sessao || !dados ? (
          <>
            <div className="pt-2 text-center">
              <img src={logo} alt="Thor BJJ CF" className="mx-auto h-16 w-16 rounded-full object-cover ring-2 ring-red-600" />
              <h1 className="mt-3 text-xl font-bold tracking-wide">Bem-vindo ao portal</h1>
              <p className="mt-1 text-sm text-neutral-400">
                Acompanhe sua frequência, sua mensalidade e a loja da academia.
              </p>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900 p-5">
              <h2 className="text-base font-bold">Entrar no portal</h2>
              <p className="mt-1 text-sm text-neutral-400">
                Use a sua matrícula e o telefone com DDD (ou o CPF) cadastrado na academia.
                Para alunos kids, o responsável entra com a matrícula do aluno e o próprio telefone.
              </p>
              <div className="mt-5 space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="portal-matricula" className="text-neutral-300">Matrícula *</Label>
                  <Input
                    id="portal-matricula"
                    value={matricula}
                    onChange={(e) => setMatricula(e.target.value.replace(/\D/g, ""))}
                    placeholder="Ex.: 42"
                    inputMode="numeric"
                    className="h-12 rounded-xl border-neutral-700 bg-neutral-800 text-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="portal-segredo" className="text-neutral-300">Telefone com DDD ou CPF *</Label>
                  <Input
                    id="portal-segredo"
                    value={segredo}
                    onChange={(e) => setSegredo(e.target.value)}
                    placeholder="(22) 99999-9999 ou CPF"
                    inputMode="numeric"
                    className="h-12 rounded-xl border-neutral-700 bg-neutral-800 text-white"
                    onKeyDown={(e) => { if (e.key === "Enter") entrar(); }}
                  />
                </div>
                <Button className="h-12 w-full rounded-xl bg-red-600 text-base text-white hover:bg-red-700" onClick={entrar} disabled={busy}>
                  {busy ? "Verificando…" : "Entrar"}
                </Button>
                <p className="text-center text-xs text-neutral-500">
                  Sem senha: a verificação usa os dados do seu cadastro. Não compartilhe sua matrícula com outras pessoas.
                </p>
              </div>
            </div>
            <LojaVitrine produtos={vitrine} />
          </>
        ) : carregando ? (
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 text-center text-sm text-neutral-400">
            Carregando seus dados…
          </div>
        ) : (
          <>
            {/* Cartão de destaque do aluno */}
            <section className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900">
              <div className="h-1.5 bg-red-600" />
              <div className="p-5">
                <div className="flex items-center gap-3">
                  <div className="relative shrink-0">
                    {dados.foto_url ? (
                      <img
                        src={dados.foto_url}
                        alt={dados.nome}
                        className="h-14 w-14 rounded-full object-cover ring-2 ring-red-600"
                      />
                    ) : (
                      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-xl font-extrabold text-white">
                        {primeiroNome(dados.nome).charAt(0).toUpperCase()}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => inputFotoRef.current?.click()}
                      disabled={trocandoFoto}
                      aria-label="Trocar foto de perfil"
                      title="Trocar foto de perfil"
                      className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white ring-2 ring-neutral-900 active:bg-red-500 disabled:opacity-60"
                    >
                      <Camera className="h-3.5 w-3.5" />
                    </button>
                    <input
                      ref={inputFotoRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void trocarFoto(f);
                        e.target.value = "";
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wider text-neutral-500">Olá,</p>
                    <p className="truncate text-xl font-bold leading-tight">{dados.nome}</p>
                    <p className="text-xs text-neutral-400">Matrícula {dados.matricula}</p>
                  </div>
                </div>

                <div className="mt-5 flex flex-col items-start gap-1.5">
                  <FaixaBelt faixa={dados.faixa} graus={dados.graus} size="lg" />
                  <p className="text-sm text-neutral-400">
                    Treinando há <strong className="text-white">{tempoTreinoTexto(dados.inicio_treino)}</strong>
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-3 divide-x divide-neutral-800 rounded-xl border border-neutral-800 bg-black/40 text-center">
                  <div className="px-2 py-3">
                    <p className="text-lg font-extrabold leading-none">{dados.frequencia_mes.treinos}</p>
                    <p className="mt-1 text-[11px] text-neutral-400">treinos no mês</p>
                  </div>
                  <div className="px-2 py-3">
                    <p className="text-lg font-extrabold leading-none">{dados.frequencia_mes.dias_distintos}</p>
                    <p className="mt-1 text-[11px] text-neutral-400">dias de treino</p>
                  </div>
                  <div className="px-2 py-3">
                    <p className="truncate text-sm font-bold leading-tight">{dados.plano_ativo ?? "—"}</p>
                    <p className="mt-1 text-[11px] text-neutral-400">plano atual</p>
                  </div>
                </div>
              </div>
            </section>

            {/* Ações rápidas */}
            <section className="flex gap-2">
              {dados.whatsapp_academia && (
                <a
                  href={linkWhatsApp(dados.whatsapp_academia, dados.nome, dados.matricula)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-1 flex-col items-center gap-1.5 rounded-2xl border border-neutral-800 bg-neutral-900 px-2 py-3.5 text-center active:bg-neutral-800"
                >
                  <MessageCircle className="h-5 w-5 text-green-500" />
                  <span className="text-xs font-medium">WhatsApp</span>
                </a>
              )}
              {termoAssinado && (
                <button
                  onClick={() => setTermoAberto(true)}
                  className="flex flex-1 flex-col items-center gap-1.5 rounded-2xl border border-neutral-800 bg-neutral-900 px-2 py-3.5 text-center active:bg-neutral-800"
                >
                  <FileText className="h-5 w-5 text-red-500" />
                  <span className="text-xs font-medium">Ver termo</span>
                </button>
              )}
              <button
                onClick={abrirEdicao}
                className="flex flex-1 flex-col items-center gap-1.5 rounded-2xl border border-neutral-800 bg-neutral-900 px-2 py-3.5 text-center active:bg-neutral-800"
              >
                <Pencil className="h-5 w-5 text-neutral-300" />
                <span className="text-xs font-medium">Editar dados</span>
              </button>
            </section>

            {/* Frequência — calendário do mês */}
            <section id="frequencia" className="scroll-mt-20 rounded-2xl border border-neutral-800 bg-neutral-900 p-5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="flex items-center gap-2 font-semibold">
                  <CalendarDays className="h-4 w-4 text-red-500" /> Frequência
                </h3>
                <span className="text-xs text-neutral-400">{calendario.nomeMes}</span>
              </div>
              <p className="mt-1 text-sm text-neutral-400">
                <strong className="text-white">{dados.frequencia_mes.treinos}</strong> treinos em{" "}
                <strong className="text-white">{dados.frequencia_mes.dias_distintos}</strong> dias
              </p>
              <div className="mt-4 grid grid-cols-7 gap-1.5 text-center">
                {DIAS_SEMANA.map((d, i) => (
                  <span key={i} className="text-[10px] font-semibold uppercase text-neutral-500">{d}</span>
                ))}
                {Array.from({ length: calendario.primeiroDiaSemana }).map((_, i) => (
                  <span key={`vazio-${i}`} />
                ))}
                {calendario.dias.map((d) => (
                  <span
                    key={d.iso}
                    title={`${fmtDate(d.iso)}${d.treinou ? " — treinou" : ""}`}
                    className={[
                      "flex h-9 items-center justify-center rounded-lg text-xs font-medium",
                      d.treinou
                        ? "bg-red-600 text-white"
                        : d.futuro
                          ? "text-neutral-600"
                          : "bg-neutral-800/70 text-neutral-300",
                      d.hoje ? "ring-2 ring-red-400" : "",
                    ].join(" ")}
                  >
                    {d.dia}
                  </span>
                ))}
              </div>
              <p className="mt-3 flex items-center gap-3 text-[11px] text-neutral-500">
                <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-600" /> Treinou</span>
                <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm ring-2 ring-red-400" /> Hoje</span>
                <span className="ml-auto">Registro da catraca</span>
              </p>
            </section>

            {/* Financeiro */}
            <section id="financeiro" className="scroll-mt-20 rounded-2xl border border-neutral-800 bg-neutral-900 p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Wallet className="h-4 w-4 text-red-500" /> Próxima mensalidade
                </h3>
                {prox && (
                  <span
                    className={[
                      "rounded-full px-2.5 py-1 text-xs font-medium",
                      prox.atrasada ? "bg-red-600/20 text-red-400" : "bg-green-600/20 text-green-400",
                    ].join(" ")}
                  >
                    {prox.atrasada ? "Em atraso" : "Em dia"}
                  </span>
                )}
              </div>

              {prox ? (
                <div className="mt-3">
                  <p className="text-3xl font-extrabold tracking-tight">{fmtBRL(prox.valor)}</p>
                  <p className="mt-1 text-sm text-neutral-400">
                    Vencimento <span className="font-medium text-white">{fmtDate(prox.data_vencimento)}</span>
                    {prox.descricao ? <> · {prox.descricao}</> : null}
                  </p>
                  {dados.em_aberto_total > Number(prox.valor) && (
                    <p className="mt-2 text-xs text-neutral-400">
                      Total em aberto: {fmtBRL(dados.em_aberto_total)} — procure a recepção para acertar as demais parcelas.
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-3 flex items-center gap-2 text-sm text-neutral-300">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-green-500" />
                  Nenhuma mensalidade pendente. Oss!
                </p>
              )}

              {dados.chave_pix ? (
                <div className="mt-4 rounded-xl border border-neutral-700 bg-neutral-800/70 p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Pagar via Pix</p>
                  <p className="mt-1.5 break-all font-mono text-sm">{dados.chave_pix}</p>
                  <Button className="mt-3 h-11 w-full rounded-xl bg-red-600 text-white hover:bg-red-700" onClick={copiarPix}>
                    {copiado ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                    {copiado ? "Chave copiada!" : "Copiar chave Pix"}
                  </Button>
                  <p className="mt-2 text-xs text-neutral-500">
                    Pague e envie o comprovante no WhatsApp da academia. A baixa é feita pela recepção.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-xs text-neutral-500">
                  Chave Pix ainda não configurada pela academia — fale com a recepção para pagar.
                </p>
              )}
            </section>

            <LojaVitrine produtos={vitrine} />
          </>
        )}

      </div>

      {/* Navegação inferior estilo app (só depois do login) */}
      {logado && (
        <nav className="fixed bottom-0 left-1/2 z-20 w-full max-w-lg -translate-x-1/2 border-t border-neutral-800 bg-neutral-950/95 backdrop-blur">
          <div className="grid grid-cols-4">
            <button onClick={() => rolarPara("inicio")} className="flex flex-col items-center gap-0.5 py-2.5 text-neutral-300 active:text-white">
              <Home className="h-5 w-5" />
              <span className="text-[11px]">Início</span>
            </button>
            <button onClick={() => rolarPara("frequencia")} className="flex flex-col items-center gap-0.5 py-2.5 text-neutral-300 active:text-white">
              <CalendarDays className="h-5 w-5" />
              <span className="text-[11px]">Frequência</span>
            </button>
            <button onClick={() => rolarPara("financeiro")} className="flex flex-col items-center gap-0.5 py-2.5 text-neutral-300 active:text-white">
              <Wallet className="h-5 w-5" />
              <span className="text-[11px]">Financeiro</span>
            </button>
            <button onClick={() => rolarPara("loja")} className="flex flex-col items-center gap-0.5 py-2.5 text-neutral-300 active:text-white">
              <ShoppingBag className="h-5 w-5" />
              <span className="text-[11px]">Loja</span>
            </button>
          </div>
        </nav>
      )}

      <TermoDialog open={termoAberto} onOpenChange={setTermoAberto} termo={termoAssinado} />

      {/* Editar dados de contato do aluno (telefone e e-mail) */}
      <Dialog open={editando} onOpenChange={setEditando}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl bg-neutral-900 text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar meus dados</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="tel-edit">Telefone (WhatsApp)</Label>
              <Input
                id="tel-edit"
                inputMode="tel"
                value={telEdit}
                onChange={(e) => setTelEdit(e.target.value)}
                placeholder="(22) 99999-9999"
                className="h-12 rounded-xl bg-neutral-950"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email-edit">E-mail</Label>
              <Input
                id="email-edit"
                type="email"
                value={emailEdit}
                onChange={(e) => setEmailEdit(e.target.value)}
                placeholder="voce@email.com"
                className="h-12 rounded-xl bg-neutral-950"
              />
            </div>
            <p className="text-xs leading-relaxed text-neutral-400">
              Nome, CPF, data de nascimento e faixa só podem ser alterados na recepção da academia.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditando(false)} disabled={salvandoPerfil}>
              Cancelar
            </Button>
            <Button onClick={salvarEdicao} disabled={salvandoPerfil} className="bg-red-600 text-white hover:bg-red-700">
              {salvandoPerfil ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Vitrine da loja da academia (Fase 4, item 8) — só leitura.
 * Mostra os produtos ativos com preços e os tamanhos em estoque.
 * NÃO há compra pelo portal nesta fase: a compra é na recepção.
 * Se a loja ainda não tiver produtos (ou a função falhar), a seção
 * simplesmente não aparece — o portal continua funcionando.
 */
function LojaVitrine({ produtos }: { produtos: VitrineProduto[] | null }) {
  if (!produtos || produtos.length === 0) return null;
  return (
    <div id="loja" className="scroll-mt-20">
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h3 className="flex items-center gap-2 font-semibold">
          <ShoppingBag className="h-4 w-4 text-red-500" /> Loja da academia
        </h3>
        <span className="text-xs text-neutral-400">Compre na recepção</span>
      </div>
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
        {produtos.map((p) => (
          <article
            key={p.id}
            className="flex w-[220px] shrink-0 snap-start flex-col justify-between rounded-2xl border border-neutral-800 bg-neutral-900 p-4"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                {tipoProdutoLabel(p.tipo)}
              </p>
              <p className="mt-1 font-bold leading-snug">{p.nome}</p>
              {p.tamanhos.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {p.tamanhos.map((t) => (
                    <span key={t.tamanho} className="rounded-full border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-300">
                      {t.tamanho}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-neutral-500">Tamanho único</p>
              )}
            </div>
            <p className="mt-4 text-xl font-extrabold text-red-400">{fmtBRL(p.preco)}</p>
          </article>
        ))}
      </div>
      <p className="mt-2 px-1 text-xs text-neutral-500">
        Preços e disponibilidade sujeitos a confirmação na recepção — a compra é feita presencialmente.
      </p>
    </div>
  );
}
