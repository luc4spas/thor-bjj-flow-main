export const fmtBRL = (v: number | string | null | undefined) =>
  Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const fmtDate = (d: string | Date | null | undefined) => {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d + (d.length === 10 ? "T00:00:00" : "")) : d;
  return dt.toLocaleDateString("pt-BR");
};

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Competência de uma parcela ("2026-12" → "dez/2026"). */
export const fmtCompetencia = (comp: string | null | undefined) => {
  if (!comp) return "—";
  const m = comp.match(/^(\d{4})-(\d{2})/);
  if (!m) return comp;
  const mes = MESES_CURTOS[Number(m[2]) - 1] ?? m[2];
  return `${mes}/${m[1]}`;
};

/** Formata telefone brasileiro para exibição (somente visual, não altera o dado). */
export const fmtTelefone = (t: string | null | undefined) => {
  if (!t) return "—";
  const d = t.replace(/\D/g, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return t;
};

/** Duração de plano em meses, com o plural certo: "1 mês", "2 meses". */
export const fmtDuracaoMeses = (meses: number | null | undefined) => {
  const m = Number(meses ?? 0);
  if (!m || m <= 0) return "—";
  return m === 1 ? "1 mês" : `${m} meses`;
};

/**
 * Duração que o NOME do plano sugere (Bimestral = 2, Trimestral = 3,
 * Semestral = 6, Anual = 12). Só exibição: se divergir da duração
 * cadastrada, a tela avisa para revisar — a correção do dado depende
 * da lista oficial de planos (decisão pendente, ver Fase 1).
 */
export const duracaoSugeridaPeloNome = (nome: string | null | undefined): number | null => {
  if (!nome) return null;
  const n = nome.toLowerCase();
  if (n.includes("bimestral")) return 2;
  if (n.includes("trimestral")) return 3;
  if (n.includes("semestral")) return 6;
  if (n.includes("anual")) return 12;
  if (n.includes("mensal")) return 1;
  return null;
};
