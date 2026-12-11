/**
 * Paleta oficial de faixas — Thor BJJ Flow (Fase 2 do plano UI/UX).
 *
 * Regra: uma cor por faixa, igual em Dashboard, Relatórios, ficha do
 * aluno e Frequência. Antes a cor da Branca mudava entre telas (branca
 * no Dashboard, amarela em Relatórios) e o gráfico de Relatórios usava
 * cores pela posição no array, não pela faixa — se uma faixa não
 * existisse na base, todas as cores seguintes trocavam de faixa.
 *
 * A faixa Preta usa um cinza bem escuro (#374151) em vez de preto puro
 * para continuar visível sobre o tema escuro do sistema.
 */

export const FAIXAS = [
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

export const FAIXA_CORES: Record<string, string> = {
  Branca: "#e5e7eb",
  Cinza: "#9ca3af",
  Amarela: "#fde047",
  Laranja: "#fb923c",
  Verde: "#16a34a",
  Azul: "#3b82f6",
  Roxa: "#a855f7",
  Marrom: "#92400e",
  Preta: "#374151",
};

export const COR_FAIXA_PADRAO = "#6b7280";

/** Cor oficial de uma faixa (nome exato do cadastro). */
export function corFaixa(faixa: string | null | undefined): string {
  if (!faixa) return COR_FAIXA_PADRAO;
  return FAIXA_CORES[faixa] ?? COR_FAIXA_PADRAO;
}
