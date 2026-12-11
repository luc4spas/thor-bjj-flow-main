/**
 * Exportação de listas em planilha — Thor BJJ Flow (Fase 2).
 * Reutiliza a dependência `xlsx`, já usada pela exportação de NFS-e em
 * Relatórios (import dinâmico, sem aumentar o bundle inicial).
 */

import { format } from "date-fns";

/** Baixa `rows` como arquivo .xlsx. As chaves dos objetos viram as colunas. */
export async function exportarXLSX(
  rows: Record<string, unknown>[],
  nomeBase: string,
  aba = "Dados",
): Promise<string> {
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, aba);
  const fileName = `${nomeBase}_${format(new Date(), "yyyyMMdd_HHmmss")}.xlsx`;
  XLSX.writeFile(workbook, fileName);
  return fileName;
}
