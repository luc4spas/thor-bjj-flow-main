/**
 * Alerta de aluno sumindo — Thor BJJ Flow (Fase 3, item 1).
 *
 * A catraca registra a presença real (checkins). O alerta compara o padrão
 * do aluno — média semanal de treinos nas 6 semanas anteriores às últimas
 * 2 semanas (janela de 8 semanas no total) — com o comportamento recente:
 *
 * - "sumiu": aluno com padrão de ao menos 1 treino por semana, zero
 *   check-ins nos últimos 14 dias e 10 ou mais dias sem treinar.
 * - "em-risco": 7 a 9 dias sem treinar com padrão de ao menos 1 treino
 *   por semana, ou queda de 50% ou mais na média das últimas 2 semanas
 *   em relação ao padrão.
 *
 * Só entram alunos com contrato ativo. O contato feito com o aluno é
 * registrado na tabela `contatos_retencao` (ver RegistrarContatoDialog).
 */

export type NivelAlerta = "sumiu" | "em-risco";

export interface AlertaSumindo {
  id_aluno: string;
  nome: string;
  telefone: string | null;
  faixa: string | null;
  graus: number | null;
  mediaSemanalBase: number;
  mediaSemanalRecente: number;
  ultimoAcesso: string | null;
  diasSemTreino: number;
  nivel: NivelAlerta;
  ultimoContatoEm: string | null;
  ultimoContatoCanal: string | null;
}

export interface CheckinRetencao {
  id_aluno: string;
  data_hora: string;
}

export interface AlunoRetencao {
  id: string;
  nome: string;
  telefone: string | null;
  faixa: string | null;
  graus: number | null;
}

export interface ContatoRetencao {
  id_aluno: string;
  canal: string;
  created_at: string;
}

const DIA_MS = 24 * 3600 * 1000;

export function calcularAlertasSumindo(
  alunosAtivos: AlunoRetencao[],
  checkins: CheckinRetencao[],
  ultimosContatos: ContatoRetencao[],
  hoje = new Date(),
): AlertaSumindo[] {
  const hoje0 = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime();
  const inicioRecente = hoje0 - 14 * DIA_MS;
  const inicioBase = hoje0 - 56 * DIA_MS;

  const porAluno = new Map<string, { base: number; recente: number; ultimo: string | null }>();
  for (const c of checkins) {
    const t = new Date(c.data_hora).getTime();
    if (Number.isNaN(t) || t > hoje0 + DIA_MS - 1) continue;
    const reg = porAluno.get(c.id_aluno) ?? { base: 0, recente: 0, ultimo: null };
    if (t >= inicioRecente) reg.recente += 1;
    else if (t >= inicioBase) reg.base += 1;
    if (!reg.ultimo || c.data_hora > reg.ultimo) reg.ultimo = c.data_hora;
    porAluno.set(c.id_aluno, reg);
  }

  const contatoPorAluno = new Map<string, ContatoRetencao>();
  for (const ct of ultimosContatos) {
    const atual = contatoPorAluno.get(ct.id_aluno);
    if (!atual || ct.created_at > atual.created_at) contatoPorAluno.set(ct.id_aluno, ct);
  }

  const alertas: AlertaSumindo[] = [];
  for (const a of alunosAtivos) {
    const reg = porAluno.get(a.id);
    // Sem nenhum check-in nas últimas 8 semanas: não há padrão para
    // comparar — não entra no alerta (ver Frequência para investigar).
    if (!reg) continue;
    const mediaBase = reg.base / 6;
    const mediaRecente = reg.recente / 2;
    if (mediaBase < 1) continue;

    const ultimoDia = reg.ultimo ? reg.ultimo.slice(0, 10) : null;
    const hojeDia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
    const diasSemTreino = ultimoDia === null
      ? 56
      : Math.max(
          0,
          Math.round(
            (Date.parse(`${hojeDia}T00:00:00Z`) - Date.parse(`${ultimoDia}T00:00:00Z`)) / DIA_MS,
          ),
        );

    let nivel: NivelAlerta | null = null;
    if (reg.recente === 0 && diasSemTreino >= 10) nivel = "sumiu";
    else if (
      (diasSemTreino >= 7 && diasSemTreino < 10) ||
      (mediaRecente <= mediaBase * 0.5 && diasSemTreino >= 7)
    ) {
      nivel = "em-risco";
    }
    if (!nivel) continue;

    const contato = contatoPorAluno.get(a.id);
    alertas.push({
      id_aluno: a.id,
      nome: a.nome,
      telefone: a.telefone,
      faixa: a.faixa,
      graus: a.graus,
      mediaSemanalBase: Math.round(mediaBase * 10) / 10,
      mediaSemanalRecente: Math.round(mediaRecente * 10) / 10,
      ultimoAcesso: reg.ultimo,
      diasSemTreino,
      nivel,
      ultimoContatoEm: contato?.created_at ?? null,
      ultimoContatoCanal: contato?.canal ?? null,
    });
  }

  // Quem sumiu há mais tempo primeiro; "sumiu" antes de "em-risco".
  return alertas.sort((x, y) =>
    (x.nivel === y.nivel ? y.diasSemTreino - x.diasSemTreino : x.nivel === "sumiu" ? -1 : 1),
  );
}
