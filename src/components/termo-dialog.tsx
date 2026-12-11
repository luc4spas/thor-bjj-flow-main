/**
 * Termo assinado — visualização e impressão (Fase 4).
 *
 * Exibe o snapshot do texto do termo que foi assinado (o texto guardado
 * no banco, nunca o texto atual do app), com data/hora da assinatura e
 * o nome digitado como assinatura. O botão "Imprimir / salvar PDF" abre
 * a versão para impressão em HTML (src/lib/portal.ts,
 * termoHtmlImprimivel): no navegador, "Salvar como PDF" gera o PDF —
 * sem dependência pesada de PDF no projeto.
 */

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AVISO_TERMO_REVISAO, imprimirTermo } from "@/lib/portal";
import { Printer } from "lucide-react";

export interface TermoAssinado {
  alunoNome: string;
  textoTermo: string;
  termoVersao: string;
  assinaturaNome: string;
  dataAssinatura: string | null;
}

export function TermoDialog({
  open,
  onOpenChange,
  termo,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termo: TermoAssinado | null;
}) {
  const dataFmt = termo?.dataAssinatura
    ? new Date(termo.dataAssinatura).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Termo de responsabilidade assinado</DialogTitle>
        </DialogHeader>

        {!termo ? (
          <p className="text-sm text-muted-foreground">Nenhum termo selecionado.</p>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              <p><span className="text-muted-foreground">Aluno(a): </span><strong>{termo.alunoNome}</strong></p>
              <p><span className="text-muted-foreground">Assinado por: </span>{termo.assinaturaNome}</p>
              <p><span className="text-muted-foreground">Data/hora: </span>{dataFmt}</p>
              <p><span className="text-muted-foreground">Versão do termo: </span>{termo.termoVersao}</p>
            </div>

            <div className="max-h-80 overflow-y-auto rounded-lg border bg-card p-4 text-sm whitespace-pre-line">
              {termo.textoTermo}
            </div>

            <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              {AVISO_TERMO_REVISAO}
            </p>

            <div className="rounded-lg border bg-card p-4 text-center">
              <div className="mx-auto w-72 border-t border-foreground pt-1 text-sm font-medium">
                {termo.assinaturaNome}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Assinatura (nome digitado) · {dataFmt}</p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Fechar</Button>
          {termo && (
            <Button
              onClick={() =>
                imprimirTermo({
                  alunoNome: termo.alunoNome,
                  textoTermo: termo.textoTermo,
                  termoVersao: termo.termoVersao,
                  assinaturaNome: termo.assinaturaNome,
                  dataAssinatura: termo.dataAssinatura,
                })
              }
            >
              <Printer className="mr-1 h-3 w-3" /> Imprimir / salvar PDF
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
