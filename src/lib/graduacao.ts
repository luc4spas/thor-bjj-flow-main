/**
 * Graduação por mérito — Thor BJJ Flow (Fase 4, item 5).
 *
 * Quem está apto: frequência acumulada + tempo de faixa, comparados com
 * os critérios configuráveis por faixa (tabela criterios_graduacao).
 * A frequência é contada nos checkins desde o início da faixa atual;
 * o tempo de faixa é medido desde a mesma data.
 *
 * O banco NÃO tinha data de início da faixa atual do aluno. A origem
 * usada é a melhor disponível, nesta ordem — e a tela mostra qual foi:
 *   1. "graduacao"  — data da última graduação em historico_graduacoes
 *                      (fonte exata; passa a existir após a primeira
 *                      graduação aplicada pelo sistema).
 *   2. "faixa"      — alunos.data_inicio_faixa, preenchida a cada
 *                      graduação aplicada (ver aplicarGraduacao).
 *   3. "contrato"  — data de início do contrato ativo do aluno.
 *   4. "cadastro"  — data de cadastro do aluno (alunos.created_at).
 * Os casos 3 e 4 são APROXIMADOS: o aluno pode ter a faixa atual desde
 * antes do contrato/cadastro. A tela marca esses tempos como aproximados.
 */

import { FAIXAS } from "@/lib/faixas";
import { dbFase4, type CriterioGraduacao, type HistoricoGraduacao } from "@/lib/turmas";

export type OrigemInicioFaixa = "graduacao" | "faixa" | "contrato" | "cadastro";

export interface InicioFaixa {
  /** Data (AAAA-MM-DD) usada como início da faixa atual. */
  data: string;
  origem: OrigemInicioFaixa;
  /** true quando a data é uma estimativa (contrato ou cadastro). */
  aproximado: boolean;
}

export interface AlunoGraduacao {
  id: string;
  nome: string;
  faixa: string;
  graus: number;
  telefone: string | null;
  turma_id: string | null;
  data_inicio_faixa: string | null;
  created_at: string;
}

export interface ContratoAtivoAluno {
  id_aluno: string;
  data_inicio: string;
}

export interface CheckinGraduacao {
  id_aluno: string;
  data_hora: string;
}

export interface AvaliacaoApto {
  aluno: AlunoGraduacao;
  proximaFaixa: string | null;
  frequencia: number;
  frequenciaMinima: number;
  tempoMeses: number;
  tempoMinimoMeses: number;
  inicioFaixa: InicioFaixa;
  contratoAtivo: boolean;
  /** Motivo textual quando não está apto (null quando está apto). */
  motivoNaoApto: string | null;
  apto: boolean;
}

const DIA_MS = 24 * 3600 * 1000;

/** Próxima faixa na hierarquia (Branca → … → Preta). Preta não tem próxima. */
export function proximaFaixa(faixa: string | null | undefined): string | null {
  if (!faixa) return null;
  const idx = FAIXAS.indexOf(faixa as (typeof FAIXAS)[number]);
  if (idx < 0 || idx >= FAIXAS.length - 1) return null;
  return FAIXAS[idx + 1];
}

/** Meses completos entre duas datas (AAAA-MM-DD). */
export function mesesEntre(inicio: string, fim = new Date()): number {
  const d0 = new Date(`${inicio}T00:00:00`);
  if (Number.isNaN(d0.getTime())) return 0;
  let meses = (fim.getFullYear() - d0.getFullYear()) * 12 + (fim.getMonth() - d0.getMonth());
  if (fim.getDate() < d0.getDate()) meses -= 1;
  return Math.max(0, meses);
}

function soData(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Melhor data disponível para o início da faixa atual do aluno.
 * Ordem: última graduação registrada → data_inicio_faixa → contrato
 * ativo → cadastro. As duas últimas origens são aproximadas.
 */
export function estimarInicioFaixa(
  aluno: Pick<AlunoGraduacao, "created_at" | "data_inicio_faixa">,
  ultimaGraduacao: HistoricoGraduacao | null,
  contratoAtivo: ContratoAtivoAluno | null,
): InicioFaixa {
  if (ultimaGraduacao) {
    return { data: soData(ultimaGraduacao.data_graduacao), origem: "graduacao", aproximado: false };
  }
  if (aluno.data_inicio_faixa) {
    return { data: soData(aluno.data_inicio_faixa), origem: "faixa", aproximado: false };
  }
  if (contratoAtivo) {
    return { data: soData(contratoAtivo.data_inicio), origem: "contrato", aproximado: true };
  }
  return { data: soData(aluno.created_at), origem: "cadastro", aproximado: true };
}

export const ROTULO_ORIGEM_INICIO_FAIXA: Record<OrigemInicioFaixa, string> = {
  graduacao: "desde a última graduação registrada",
  faixa: "data da faixa registrada no cadastro",
  contrato: "desde o início do contrato ativo (aproximado)",
  cadastro: "desde o cadastro do aluno (aproximado)",
};

/**
 * Avalia todos os alunos contra os critérios da faixa atual.
 * Frequência = checkins desde o início da faixa (estimado quando não
 * há registro exato). Aluno sem próxima faixa (Preta) nunca entra
 * como apto — a graduação de graus da Preta continua manual.
 */
export function avaliarAptos(
  alunos: AlunoGraduacao[],
  criterios: CriterioGraduacao[],
  checkins: CheckinGraduacao[],
  ultimasGraduacoes: Map<string, HistoricoGraduacao>,
  contratosAtivos: Map<string, ContratoAtivoAluno>,
  hoje = new Date(),
): AvaliacaoApto[] {
  const criterioPorFaixa = new Map(criterios.map((c) => [c.faixa, c]));

  // Check-ins por aluno, ordenados — contagem desde o início da faixa.
  const checkinsPorAluno = new Map<string, string[]>();
  for (const c of checkins) {
    const lista = checkinsPorAluno.get(c.id_aluno) ?? [];
    lista.push(c.data_hora);
    checkinsPorAluno.set(c.id_aluno, lista);
  }

  return alunos.map((aluno) => {
    const proxima = proximaFaixa(aluno.faixa);
    const criterio = criterioPorFaixa.get(aluno.faixa);
    const contrato = contratosAtivos.get(aluno.id) ?? null;
    const inicioFaixa = estimarInicioFaixa(aluno, ultimasGraduacoes.get(aluno.id) ?? null, contrato);
    const frequencia = (checkinsPorAluno.get(aluno.id) ?? []).filter(
      (d) => d.slice(0, 10) >= inicioFaixa.data,
    ).length;
    const tempoMeses = mesesEntre(inicioFaixa.data, hoje);
    const frequenciaMinima = criterio?.frequencia_minima ?? 0;
    const tempoMinimoMeses = criterio?.tempo_minimo_meses ?? 0;

    let motivoNaoApto: string | null = null;
    if (!proxima) {
      motivoNaoApto = "Faixa Preta: topo da hierarquia — graduação de graus é manual.";
    } else if (!contrato) {
      motivoNaoApto = "Sem contrato ativo.";
    } else if (frequencia < frequenciaMinima) {
      motivoNaoApto = `Frequência abaixo do mínimo (${frequencia} de ${frequenciaMinima} treinos).`;
    } else if (tempoMeses < tempoMinimoMeses) {
      motivoNaoApto = `Tempo de faixa abaixo do mínimo (${tempoMeses} de ${tempoMinimoMeses} meses).`;
    }

    return {
      aluno,
      proximaFaixa: proxima,
      frequencia,
      frequenciaMinima,
      tempoMeses,
      tempoMinimoMeses,
      inicioFaixa,
      contratoAtivo: !!contrato,
      motivoNaoApto,
      apto: motivoNaoApto === null,
    };
  });
}

export interface AplicarGraduacaoInput {
  aluno: AlunoGraduacao;
  novaFaixa: string;
  /** Data da graduação (AAAA-MM-DD). Padrão: hoje. */
  data?: string;
  observacao?: string;
  criadoPor?: string | null;
}

/**
 * Aplica uma graduação: registra no histórico, atualiza faixa e graus
 * do aluno (nova faixa começa com 0 graus) e grava a data de início da
 * nova faixa — a partir daí o tempo de faixa passa a ser exato.
 * Retorna o registro de histórico criado (para o certificado).
 */
export async function aplicarGraduacao(
  input: AplicarGraduacaoInput,
): Promise<HistoricoGraduacao> {
  const { aluno, novaFaixa } = input;
  const data = input.data ?? new Date().toISOString().slice(0, 10);

  const { data: historico, error: errHist } = await dbFase4
    .from("historico_graduacoes")
    .insert({
      id_aluno: aluno.id,
      faixa_anterior: aluno.faixa,
      nova_faixa: novaFaixa,
      graus_anterior: aluno.graus,
      graus_novos: 0,
      data_graduacao: data,
      observacao: input.observacao?.trim() || null,
      criado_por: input.criadoPor ?? null,
    })
    .select()
    .single();
  if (errHist) throw errHist;

  const { error: errAluno } = await dbFase4
    .from("alunos")
    .update({ faixa: novaFaixa, graus: 0, data_inicio_faixa: data })
    .eq("id", aluno.id);
  if (errAluno) throw errAluno;

  return historico as HistoricoGraduacao;
}
