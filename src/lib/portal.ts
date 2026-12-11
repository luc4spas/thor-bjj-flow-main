/**
 * Portal do aluno + cadastro por link com termo digital — Fase 4.
 *
 * Fonte única do texto do termo, dos tipos do portal e das chamadas às
 * funções SECURITY DEFINER da migration 20261211170100. O texto do termo
 * é enviado junto com o cadastro e guardado como snapshot no banco, para
 * o documento assinado nunca mudar depois.
 *
 * ATENÇÃO — TEXTO DO TERMO: este é um texto padrão curto, não revisado
 * por advogado. A academia deve revisar o texto com um advogado antes de
 * divulgar o link de cadastro. O aviso aparece na tela de cadastro.
 */

import { supabase } from "@/integrations/supabase/client";

export const TERMO_VERSAO = "2026-12-11 v1";

/** Aviso exibido na tela de cadastro e na impressão do termo. */
export const AVISO_TERMO_REVISAO =
  "Texto padrão de responsabilidade para a prática de jiu-jitsu. A academia deve revisar este texto com um advogado antes de usá-lo como documento oficial.";

export const TERMO_TEXTO = `TERMO DE RESPONSABILIDADE — PRÁTICA DE JIU-JITSU
Thor BJJ CF — Cabo Frio, RJ

1. Declaro que estou ciente de que a prática do jiu-jitsu é uma atividade física de contato, que envolve esforço físico intenso, quedas, torções e contato corporal, e que, mesmo com todos os cuidados da equipe, existe risco de lesões.

2. Declaro que estou em boas condições de saúde para a prática de atividade física e que informei à academia qualquer condição de saúde, lesão ou limitação que possa interferir nos treinos. Comprometo-me a avisar a equipe sobre qualquer mudança na minha saúde.

3. Comprometo-me a seguir as orientações dos professores, a respeitar os colegas de treino e as regras da academia, e a usar os equipamentos de proteção recomendados.

4. Em caso de menor de idade, o responsável legal abaixo declara que autoriza a participação do menor nas aulas e assume as declarações acima em nome dele.

5. Autorizo a academia a prestar os primeiros socorros e a acionar atendimento de emergência caso eu (ou o menor sob minha responsabilidade) precise durante as aulas.

6. Estou ciente de que este termo é registrado com a minha assinatura digitada, a data e a hora do envio, e de que a academia guarda este documento na ficha do aluno.

Ao marcar o aceite e digitar meu nome como assinatura, confirmo que li e concordo com este termo.`;

export const FAIXA_OPCOES = [
  "Branca",
  "Cinza",
  "Amarela",
  "Laranja",
  "Verde",
  "Azul",
  "Roxa",
  "Marrom",
  "Preta",
] as const;

/** Somente dígitos (para comparar telefone/CPF sem formatação). */
export function soDigitos(v: string | null | undefined): string {
  return (v ?? "").replace(/\D/g, "");
}

export function maskCPF(v: string): string {
  return v
    .replace(/\D/g, "")
    .slice(0, 11)
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

export function idadeEm(dataNascimento: string | null | undefined): number | null {
  if (!dataNascimento) return null;
  const nasc = new Date(dataNascimento + "T00:00:00");
  if (Number.isNaN(nasc.getTime())) return null;
  const hoje = new Date();
  let idade = hoje.getFullYear() - nasc.getFullYear();
  const m = hoje.getMonth() - nasc.getMonth();
  if (m < 0 || (m === 0 && hoje.getDate() < nasc.getDate())) idade -= 1;
  return idade;
}

/** "2 anos e 3 meses", "5 meses" ou "menos de 1 mês" a partir de uma data ISO. */
export function tempoTreinoTexto(inicioISO: string | null | undefined): string {
  if (!inicioISO) return "—";
  const inicio = new Date(inicioISO + (inicioISO.length === 10 ? "T00:00:00" : ""));
  if (Number.isNaN(inicio.getTime())) return "—";
  const hoje = new Date();
  let meses =
    (hoje.getFullYear() - inicio.getFullYear()) * 12 + (hoje.getMonth() - inicio.getMonth());
  if (hoje.getDate() < inicio.getDate()) meses -= 1;
  if (meses < 1) return "menos de 1 mês";
  if (meses < 12) return meses === 1 ? "1 mês" : `${meses} meses`;
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  const a = anos === 1 ? "1 ano" : `${anos} anos`;
  return resto === 0 ? a : `${a} e ${resto === 1 ? "1 mês" : `${resto} meses`}`;
}

/* ------------------------------------------------------------------ */
/* Cliente sem tipagem gerada: as tabelas/funções da Fase 4 ainda não  */
/* estão em src/integrations/supabase/types.ts (arquivo gerado, fora   */
/* do escopo desta entrega). O acesso passa por este wrapper, com      */
/* `unknown` nas bordas, em vez de espalhar `as any` pelo código.      */
/* ------------------------------------------------------------------ */

type RpcResult = { data: unknown; error: { message: string } | null };

interface UntypedClient {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<RpcResult>;
  from: (table: string) => {
    select: (...args: unknown[]) => PromiseTypeShim;
    insert: (values: unknown) => PromiseTypeShim;
    update: (values: unknown) => PromiseTypeShim;
  };
}

/** Mínimo necessário para encadear .eq/.order/.limit/.single/.maybeSingle. */
export interface PromiseTypeShim extends Promise<{ data: unknown; error: { message: string } | null }> {
  eq: (col: string, val: unknown) => PromiseTypeShim;
  neq: (col: string, val: unknown) => PromiseTypeShim;
  order: (col: string, opts?: { ascending?: boolean }) => PromiseTypeShim;
  limit: (n: number) => PromiseTypeShim;
  single: () => Promise<{ data: unknown; error: { message: string } | null }>;
  maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
}

export const dbFase4 = supabase as unknown as UntypedClient;

function rpcError(e: { message: string } | null | undefined): Error {
  return new Error(e?.message ?? "Erro inesperado");
}

/* ------------------------------------------------------------------ */
/* Portal do aluno                                                     */
/* ------------------------------------------------------------------ */

export interface PortalSessao {
  matricula: number;
  /** Token efêmero: vive só no React state (nunca em localStorage). */
  token: string;
  nome: string;
}

export interface PortalDados {
  nome: string;
  matricula: number;
  faixa: string;
  graus: number;
  plano_ativo: string | null;
  inicio_treino: string | null;
  frequencia_mes: { treinos: number; dias_distintos: number; datas: string[] };
  proxima_mensalidade: {
    valor: number;
    data_vencimento: string;
    descricao: string | null;
    competencia: string | null;
    atrasada: boolean;
  } | null;
  em_aberto_total: number;
  chave_pix: string | null;
  whatsapp_academia: string | null;
  foto_url: string | null;
  telefone: string | null;
  email: string | null;
  termo: {
    texto_termo: string;
    termo_versao: string;
    assinatura_nome: string;
    data_assinatura: string | null;
  } | null;
}

/**
 * Verifica matrícula + telefone/CPF e cria a sessão do portal (12h).
 * Não há senha: o segundo fator é o telefone ou CPF já cadastrado.
 */
export async function portalVerificar(matricula: number, segredo: string): Promise<PortalSessao> {
  const { data, error } = await dbFase4.rpc("portal_verificar", {
    p_matricula: matricula,
    p_segredo: segredo,
  });
  if (error) throw rpcError(error);
  const r = data as { token: string; matricula: number; nome: string };
  return { token: r.token, matricula: r.matricula, nome: r.nome };
}

export async function portalDados(sessao: PortalSessao): Promise<PortalDados> {
  const { data, error } = await dbFase4.rpc("portal_dados", {
    p_matricula: sessao.matricula,
    p_token: sessao.token,
  });
  if (error) throw rpcError(error);
  return data as PortalDados;
}

export async function portalEncerrar(sessao: PortalSessao): Promise<void> {
  await dbFase4.rpc("portal_encerrar", {
    p_matricula: sessao.matricula,
    p_token: sessao.token,
  });
}

/* ------------------------------------------------------------------ */
/* Foto de perfil e edição dos dados de contato (portal)               */
/* ------------------------------------------------------------------ */

const FOTO_BUCKET = "fotos-alunos";
const FOTO_MAX_BYTES = 5 * 1024 * 1024;
const FOTO_MAX_LADO = 512;

/** Reduz a foto para no máximo 512px no maior lado, em JPEG. */
export async function prepararFotoPerfil(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Escolha um arquivo de imagem.");
  }
  if (file.size > FOTO_MAX_BYTES) {
    throw new Error("A foto precisa ter no máximo 5 MB.");
  }
  const bitmap = await createImageBitmap(file);
  const escala = Math.min(1, FOTO_MAX_LADO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * escala));
  canvas.height = Math.max(1, Math.round(bitmap.height * escala));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível processar a foto.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Não foi possível processar a foto.");
  return blob;
}

/**
 * Sobe a foto do aluno para o bucket fotos-alunos (um arquivo por
 * matrícula, substituído a cada troca) e devolve a URL pública.
 */
export async function uploadFotoPerfil(matricula: number, file: File): Promise<string> {
  const blob = await prepararFotoPerfil(file);
  const caminho = `${matricula}.jpg`;
  const { error } = await supabase.storage
    .from(FOTO_BUCKET)
    .upload(caminho, blob, { upsert: true, contentType: "image/jpeg" });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from(FOTO_BUCKET).getPublicUrl(caminho);
  return `${data.publicUrl}?v=${Date.now()}`;
}

/** Grava a URL da foto no cadastro do próprio aluno da sessão. */
export async function salvarFotoPerfil(sessao: PortalSessao, fotoUrl: string): Promise<void> {
  const { error } = await dbFase4.rpc("portal_salvar_foto", {
    p_matricula: sessao.matricula,
    p_token: sessao.token,
    p_foto_url: fotoUrl.split("?")[0],
  });
  if (error) throw rpcError(error);
}

/**
 * Atualiza telefone e e-mail do próprio aluno da sessão.
 * Nome, CPF, nascimento e faixa não mudam por aqui.
 */
export async function atualizarPerfil(
  sessao: PortalSessao,
  telefone: string,
  email: string,
): Promise<{ telefone: string; email: string | null }> {
  const { data, error } = await dbFase4.rpc("portal_atualizar_perfil", {
    p_matricula: sessao.matricula,
    p_token: sessao.token,
    p_telefone: telefone,
    p_email: email,
  });
  if (error) throw rpcError(error);
  return data as { telefone: string; email: string | null };
}

/* ------------------------------------------------------------------ */
/* Cadastro por link                                                   */
/* ------------------------------------------------------------------ */

export interface CadastroPendentePayload {
  nome: string;
  cpf: string | null;
  telefone: string;
  email: string | null;
  data_nascimento: string | null;
  faixa: string | null;
  responsavel_nome: string | null;
  responsavel_cpf: string | null;
  responsavel_telefone: string | null;
  responsavel_email: string | null;
  assinatura_nome: string;
}

export async function enviarCadastroPendente(p: CadastroPendentePayload): Promise<string> {
  const { data, error } = await dbFase4.rpc("enviar_cadastro_pendente", {
    p_nome: p.nome,
    p_telefone: p.telefone,
    p_termo_texto: TERMO_TEXTO,
    p_termo_aceito: true,
    p_assinatura_nome: p.assinatura_nome,
    p_cpf: p.cpf,
    p_email: p.email,
    p_data_nascimento: p.data_nascimento,
    p_faixa: p.faixa,
    p_responsavel_nome: p.responsavel_nome,
    p_responsavel_cpf: p.responsavel_cpf,
    p_responsavel_telefone: p.responsavel_telefone,
    p_responsavel_email: p.responsavel_email,
    p_termo_versao: TERMO_VERSAO,
  });
  if (error) throw rpcError(error);
  return data as string;
}

/* ------------------------------------------------------------------ */
/* Impressão do termo (HTML imprimível — sem dependência de PDF)       */
/*                                                                     */
/* Decisão: em vez de adicionar uma lib pesada de PDF, o termo abre   */
/* numa janela de impressão com HTML próprio. No navegador, "Salvar   */
/* como PDF" gera o PDF; "Imprimir" imprime em papel. O documento     */
/* guardado no banco é o texto (snapshot); o HTML é só apresentação.  */
/* ------------------------------------------------------------------ */

export interface TermoImpressao {
  alunoNome: string;
  textoTermo: string;
  termoVersao: string;
  assinaturaNome: string;
  dataAssinatura: string | null;
}

export function termoHtmlImprimivel(t: TermoImpressao): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const dataFmt = t.dataAssinatura
    ? new Date(t.dataAssinatura).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
  const paragrafos = t.textoTermo
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => `<p>${esc(l)}</p>`)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Termo de Responsabilidade — ${esc(t.alunoNome)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 40px; line-height: 1.55; }
  header { border-bottom: 3px solid #DC2626; padding-bottom: 12px; margin-bottom: 24px; }
  header h1 { margin: 0; font-size: 22px; letter-spacing: 1px; }
  header p { margin: 4px 0 0; color: #555; font-size: 13px; }
  .aluno { background: #f5f5f5; border: 1px solid #ddd; padding: 12px 16px; margin-bottom: 20px; font-size: 14px; }
  .termo p { font-size: 14px; text-align: justify; margin: 0 0 10px; }
  .termo p:first-child { font-weight: bold; text-align: center; }
  .assinatura { margin-top: 48px; text-align: center; }
  .assinatura .linha { border-top: 1px solid #111; width: 320px; margin: 0 auto; padding-top: 6px; font-size: 14px; }
  .assinatura .data { margin-top: 8px; font-size: 13px; color: #555; }
  footer { margin-top: 40px; border-top: 1px solid #ddd; padding-top: 10px; font-size: 11px; color: #666; }
  @media print { body { margin: 20px; } }
</style>
</head>
<body>
<header>
  <h1>THOR BJJ CF</h1>
  <p>Cabo Frio · RJ · Brazilian Jiu-Jitsu · Desde 2009</p>
</header>
<div class="aluno"><strong>Aluno(a):</strong> ${esc(t.alunoNome)}<br><strong>Versão do termo:</strong> ${esc(t.termoVersao)}</div>
<div class="termo">
${paragrafos}
</div>
<div class="assinatura">
  <div class="linha">${esc(t.assinaturaNome)}</div>
  <div>Assinatura (nome digitado)</div>
  <div class="data">Assinado em ${esc(dataFmt)}</div>
</div>
<footer>${esc(AVISO_TERMO_REVISAO)}</footer>
</body>
</html>`;
}

/** Abre a versão para impressão do termo (o navegador permite salvar como PDF). */
export function imprimirTermo(t: TermoImpressao): void {
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(termoHtmlImprimivel(t));
  win.document.close();
  win.focus();
  win.print();
}
