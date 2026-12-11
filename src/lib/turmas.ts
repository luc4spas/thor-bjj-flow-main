/**
 * Turmas e grade de horários — Thor BJJ Flow (Fase 4, item 7).
 *
 * A turma é o vínculo do aluno (alunos.turma_id). Participação e lotação
 * são calculadas pelos alunos VINCULADOS, porque os checkins não
 * carregam turma: um aluno que treina em duas turmas só conta na turma
 * do seu vínculo. Essa limitação está documentada na tela de Turmas.
 *
 * As tabelas novas (turmas, criterios_graduacao, historico_graduacoes)
 * ainda não estão no types.ts gerado — a integração final regenera os
 * tipos com o Supabase CLI depois de aplicar a migration
 * 20261211170000. Até lá, o acesso passa pelo cliente tipado `dbFase4`
 * abaixo, que estende os tipos gerados sem tocar em types.ts.
 */

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface Turma {
  id: string;
  nome: string;
  professor: string | null;
  dias_semana: string[];
  horario_inicio: string | null;
  horario_fim: string | null;
  capacidade_maxima: number | null;
  ativa: boolean;
  created_at: string;
  updated_at: string;
}

export type TurmaInsert = Omit<Turma, "id" | "created_at" | "updated_at">;
export type TurmaUpdate = Partial<TurmaInsert>;

export interface CriterioGraduacao {
  id: string;
  faixa: string;
  frequencia_minima: number;
  tempo_minimo_meses: number;
  updated_at: string;
}

export interface HistoricoGraduacao {
  id: string;
  id_aluno: string;
  faixa_anterior: string;
  nova_faixa: string;
  graus_anterior: number;
  graus_novos: number;
  data_graduacao: string;
  observacao: string | null;
  criado_por: string | null;
  created_at: string;
}

/** Aluno com os campos da Fase 4 (turma_id e data_inicio_faixa). */
export type AlunoFase4 = Database["public"]["Tables"]["alunos"]["Row"] & {
  turma_id: string | null;
  data_inicio_faixa: string | null;
};

type AlunosRowFase4 = AlunoFase4;
type AlunosUpdateFase4 = Database["public"]["Tables"]["alunos"]["Update"] & {
  turma_id?: string | null;
  data_inicio_faixa?: string | null;
};

/**
 * Tipos estendidos da Fase 4 sobre os tipos gerados. Quando o types.ts
 * for regenerado com as tabelas novas, este bloco pode ser removido e
 * as chamadas passam a usar o `supabase` direto.
 */
export type DbFase4 = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      turmas: {
        Row: Turma;
        Insert: TurmaInsert;
        Update: TurmaUpdate;
        Relationships: [];
      };
      criterios_graduacao: {
        Row: CriterioGraduacao;
        Insert: Omit<CriterioGraduacao, "id" | "updated_at">;
        Update: Partial<Omit<CriterioGraduacao, "id" | "updated_at">>;
        Relationships: [];
      };
      historico_graduacoes: {
        Row: HistoricoGraduacao;
        Insert: Omit<HistoricoGraduacao, "id" | "created_at">;
        Update: Partial<Omit<HistoricoGraduacao, "id" | "created_at">>;
        Relationships: [];
      };
      alunos: {
        Row: AlunosRowFase4;
        Insert: Database["public"]["Tables"]["alunos"]["Insert"];
        Update: AlunosUpdateFase4;
        Relationships: Database["public"]["Tables"]["alunos"]["Relationships"];
      };
    };
  };
};

/** Cliente Supabase com as tabelas da Fase 4 tipadas. */
export const dbFase4 = supabase as unknown as SupabaseClient<DbFase4>;

/** Dias da semana na ordem da grade (segunda a domingo). */
export const DIAS_SEMANA = [
  { codigo: "seg", label: "Seg", completo: "Segunda" },
  { codigo: "ter", label: "Ter", completo: "Terça" },
  { codigo: "qua", label: "Qua", completo: "Quarta" },
  { codigo: "qui", label: "Qui", completo: "Quinta" },
  { codigo: "sex", label: "Sex", completo: "Sexta" },
  { codigo: "sab", label: "Sáb", completo: "Sábado" },
  { codigo: "dom", label: "Dom", completo: "Domingo" },
] as const;

export type DiaSemanaCodigo = (typeof DIAS_SEMANA)[number]["codigo"];

/** "seg,qua,sex" → "Seg · Qua · Sex" (na ordem da semana, não da lista). */
export function formatarDias(dias: string[] | null | undefined): string {
  if (!dias || dias.length === 0) return "—";
  const ordem = new Map(DIAS_SEMANA.map((d, i) => [d.codigo, i]));
  return [...dias]
    .filter((d) => ordem.has(d))
    .sort((a, b) => (ordem.get(a) ?? 99) - (ordem.get(b) ?? 99))
    .map((d) => DIAS_SEMANA.find((x) => x.codigo === d)?.label ?? d)
    .join(" · ");
}

/** "07:00:00" → "07:00". Aceita "07:00" como está. */
export function formatarHora(h: string | null | undefined): string {
  if (!h) return "";
  return h.slice(0, 5);
}

/** "07:00 – 08:00" ou "—" quando a turma não tem horário fixo. */
export function formatarHorario(t: Pick<Turma, "horario_inicio" | "horario_fim">): string {
  const ini = formatarHora(t.horario_inicio);
  const fim = formatarHora(t.horario_fim);
  if (!ini && !fim) return "—";
  return `${ini || "?"} – ${fim || "?"}`;
}

export interface EstatisticaTurma {
  vinculados: number;
  /** Alunos vinculados com ao menos 1 check-in nos últimos 30 dias. */
  ativos30d: number;
  /** Check-ins dos vinculados nos últimos 30 dias. */
  checkins30d: number;
  /** 0–1 quando há capacidade; null sem capacidade cadastrada. */
  lotacao: number | null;
  /** 0–1 quando há vinculados; 0 quando a turma está vazia. */
  participacao30d: number;
}

/**
 * Participação e lotação por turma, calculadas pelos alunos VINCULADOS
 * (os checkins não carregam turma — ver o comentário no topo do arquivo).
 */
export function calcularEstatisticaTurma(
  turma: Turma,
  vinculados: { id: string }[],
  checkins: { id_aluno: string; data_hora: string }[],
  hoje = new Date(),
): EstatisticaTurma {
  const ids = new Set(vinculados.map((a) => a.id));
  const inicio = hoje.getTime() - 30 * 24 * 3600 * 1000;
  const ativos = new Set<string>();
  let checkins30d = 0;
  for (const c of checkins) {
    if (!ids.has(c.id_aluno)) continue;
    if (new Date(c.data_hora).getTime() < inicio) continue;
    checkins30d += 1;
    ativos.add(c.id_aluno);
  }
  const vinculadosCount = vinculados.length;
  return {
    vinculados: vinculadosCount,
    ativos30d: ativos.size,
    checkins30d,
    lotacao:
      turma.capacidade_maxima && turma.capacidade_maxima > 0
        ? vinculadosCount / turma.capacidade_maxima
        : null,
    participacao30d: vinculadosCount > 0 ? ativos.size / vinculadosCount : 0,
  };
}
