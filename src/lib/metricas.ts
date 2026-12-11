/**
 * Dicionário de métricas — Thor BJJ Flow (Fase 1 do plano UI/UX).
 *
 * Regra de ouro: um conceito, uma fórmula, em todas as telas.
 * Dashboard, Financeiro e Relatórios devem mostrar o MESMO valor para o
 * mesmo conceito, no mesmo período. Divergência é bug bloqueante.
 *
 * Definições (aprovadas no plano de 11/12/2026):
 *
 * - Aluno ativo: aluno que possui ao menos um contrato com status "ativo".
 *   Aluno sem contrato ativo é inativo, mesmo que esteja cadastrado.
 * - Contrato ativo: contrato com status "ativo" e vigente. Contrato
 *   CONTÍNUO (renovacao_automatica, cobrança recorrente de 11/12/2026)
 *   nunca vence no calendário — conta sempre. Contrato com prazo conta
 *   apenas enquanto data_fim >= fim do mês (um contrato ativo vencido no
 *   calendário não gera receita do mês).
 * - Receita prevista (mês): soma do valor MENSAL de todos os contratos
 *   ativos do mês. Valor mensal do contrato = valor_total / duracao_meses
 *   do plano (é exatamente assim que o trigger do banco gera as parcelas
 *   em `transacoes`: `gerar_parcelas_contrato`). NÃO somar `transacoes`
 *   com vencimento no mês — essa era a fórmula antiga e gerava o valor
 *   errado (R$ 450,00 com 98 contratos ativos).
 * - Recebido (mês): soma das transações de receita com status "pago" e
 *   data_pagamento dentro do mês.
 * - Em aberto: soma das transações de receita com status "pendente"
 *   (qualquer vencimento). É o valor a receber.
 * - Inadimplência: soma das transações de receita com status "pendente"
 *   e data_vencimento anterior a hoje.
 */

export interface ContratoMensal {
  valor_total: number;
  duracao_meses: number;
  status: string;
  data_fim?: string | null;
  /** Contrato contínuo (evergreen): renova todo mês até ser cancelado. */
  renovacao_automatica?: boolean | null;
}

/** Valor mensal de um contrato: valor_total dividido pela duração do plano. */
export function valorMensalContrato(c: ContratoMensal): number {
  const duracao = Math.max(1, Number(c.duracao_meses) || 1);
  return Number(c.valor_total || 0) / duracao;
}

/**
 * Receita prevista do mês: soma do valor mensal dos contratos ativos.
 * Um contrato conta se estiver "ativo" E vigente: contrato contínuo
 * (renovacao_automatica) conta sempre — ele não tem fim; contrato com
 * prazo conta apenas enquanto data_fim estiver no mês corrente ou depois.
 * Passar a lista já filtrada por status "ativo" é suficiente; a checagem
 * de vigência é feita aqui.
 */
export function receitaPrevistaMes(
  contratos: ContratoMensal[],
  fimDoMes: Date,
): number {
  const fim = fimDoMes.toISOString().slice(0, 10);
  return contratos
    .filter((c) => c.status === "ativo")
    .filter((c) => c.renovacao_automatica || !c.data_fim || c.data_fim >= fim)
    .reduce((s, c) => s + valorMensalContrato(c), 0);
}

/**
 * Próxima cobrança de um contrato contínuo: mesmo dia de vencimento no
 * mês seguinte ao último vencimento gerado, limitado ao último dia do
 * mês (ex.: dia 30 em fevereiro vira 28/02). Mesma regra da função SQL
 * `gerar_mensalidades_proximo_ciclo()`. Retorna null quando não há
 * parcela anterior (ex.: dependente de Plano Família, que não é cobrado).
 */
export function proximaCobrancaISO(
  ultimoVencimento: string | null | undefined,
  diaVencimento: number,
): string | null {
  if (!ultimoVencimento) return null;
  const base = new Date(ultimoVencimento + "T00:00:00");
  const alvo = new Date(base.getFullYear(), base.getMonth() + 1, 1);
  const ultimoDia = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
  const dia = Math.min(Math.max(1, diaVencimento || 1), ultimoDia);
  const d = new Date(alvo.getFullYear(), alvo.getMonth(), dia);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
