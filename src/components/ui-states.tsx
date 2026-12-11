import { Skeleton } from "@/components/ui/skeleton";

/**
 * Estados padronizados de carregamento / vazio (Fase 1 do plano UI/UX).
 *
 * Regras:
 * - Carregando NUNCA é "vazio": enquanto os dados não chegam, mostra
 *   skeleton e mantém totais em branco — nunca "Nenhum registro" e
 *   nunca R$ 0,00 provisório.
 * - Vazio só aparece depois do carregamento, com explicação e, quando
 *   fizer sentido, uma ação para resolver.
 */

/** Linhas de skeleton para tabelas (substitui a linha "Carregando…"). */
export function TableSkeletonRows({ rows = 5, cols }: { rows?: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} className="border-t border-border">
          <td colSpan={cols} className="px-4 py-3">
            <Skeleton className="h-5 w-full" />
          </td>
        </tr>
      ))}
    </>
  );
}

/** Valor de KPI em branco (skeleton) enquanto carrega. */
export function KpiSkeleton() {
  return <Skeleton className="mt-1 h-8 w-24" />;
}

/** Estado vazio orientado: o que é, por que está vazio e o que fazer. */
export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {hint ? <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{hint}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}
