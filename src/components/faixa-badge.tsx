/**
 * Selo da faixa do aluno com a cor oficial (ver src/lib/faixas.ts).
 * Mesma cor em lista, ficha e frequência.
 */

import { corFaixa } from "@/lib/faixas";

export function FaixaBadge({
  faixa,
  graus,
}: {
  faixa: string | null | undefined;
  graus?: number | null;
}) {
  const nome = faixa ?? "—";
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ backgroundColor: `${corFaixa(faixa)}33`, color: "var(--foreground)" }}
      title={`Faixa ${nome}${graus ? ` · ${graus} grau(s)` : ""}`}
    >
      <span
        className="h-2.5 w-2.5 rounded-full border border-black/30"
        style={{ backgroundColor: corFaixa(faixa) }}
      />
      {nome}
      {graus ? <span className="text-muted-foreground">· {graus}º</span> : null}
    </span>
  );
}
