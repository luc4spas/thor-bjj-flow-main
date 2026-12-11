/**
 * Certificado de graduação imprimível — Thor BJJ Flow (Fase 4, item 5).
 *
 * Versão HTML imprimível, sem dependência nova: identidade da academia
 * (preto, vermelho #DC2626 e branco), nome do aluno, nova faixa com a
 * arte da faixa (FaixaBelt) e data da graduação. O botão "Imprimir"
 * chama window.print() e o CSS de impressão esconde o resto da página,
 * imprimindo só o certificado.
 */

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FaixaBelt } from "@/components/faixa-belt";
import { fmtDate } from "@/lib/format";
import { Printer } from "lucide-react";

export interface DadosCertificado {
  alunoNome: string;
  faixaAnterior: string;
  novaFaixa: string;
  grausNovos: number;
  dataGraduacao: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  dados: DadosCertificado | null;
}

export function CertificadoGraduacaoDialog({ open, onOpenChange, dados }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Certificado de graduação</DialogTitle>
        </DialogHeader>

        {dados && (
          <>
            {/* CSS de impressão: só o certificado sai no papel. */}
            <style>{`
              @media print {
                body * { visibility: hidden !important; }
                .certificado-print, .certificado-print * { visibility: visible !important; }
                .certificado-print {
                  position: absolute !important;
                  inset: 0 !important;
                  margin: 0 !important;
                  width: 100% !important;
                  max-width: none !important;
                }
              }
            `}</style>

            <Certificado dados={dados} />
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button onClick={() => window.print()} disabled={!dados}>
            <Printer className="mr-2 h-4 w-4" /> Imprimir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** O certificado em si (reutilizável fora do diálogo, se preciso). */
export function Certificado({ dados }: { dados: DadosCertificado }) {
  return (
    <div
      className="certificado-print relative overflow-hidden rounded-lg border-4 border-black bg-white text-black"
      style={{ borderColor: "#111111" }}
    >
      {/* Faixa vermelha superior e inferior — identidade Thor */}
      <div className="h-2 w-full" style={{ backgroundColor: "#DC2626" }} />
      <div className="px-8 py-8 text-center sm:px-12">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-neutral-500">
          Thor BJJ CF · Cabo Frio — RJ
        </p>
        <h2 className="mt-2 text-3xl font-black uppercase tracking-wide sm:text-4xl">
          Certificado
        </h2>
        <p className="mt-1 text-sm uppercase tracking-widest" style={{ color: "#DC2626" }}>
          de graduação
        </p>

        <p className="mt-8 text-sm text-neutral-600">Certificamos que</p>
        <p className="mt-1 text-2xl font-bold sm:text-3xl">{dados.alunoNome}</p>
        <p className="mt-4 text-sm leading-relaxed text-neutral-700">
          foi graduado(a) para a faixa{" "}
          <strong className="text-black">{dados.novaFaixa}</strong>
          {dados.faixaAnterior ? (
            <>
              {" "}— anteriormente faixa <strong className="text-black">{dados.faixaAnterior}</strong>
            </>
          ) : null}
          , em reconhecimento à frequência, ao tempo de treino e à evolução
          técnica no Brazilian Jiu-Jitsu.
        </p>

        <div className="mt-6 flex justify-center">
          <FaixaBelt faixa={dados.novaFaixa} graus={dados.grausNovos} size="md" />
        </div>

        <div className="mt-8 flex items-end justify-between gap-4 text-sm">
          <div className="text-left">
            <p className="border-t border-black pt-1 font-semibold">Thor BJJ CF</p>
            <p className="text-xs text-neutral-500">Cabo Frio — RJ · Brazilian Jiu-Jitsu · Desde 2009</p>
          </div>
          <div className="text-right">
            <p className="font-semibold">{fmtDate(dados.dataGraduacao)}</p>
            <p className="text-xs text-neutral-500">Data da graduação</p>
          </div>
        </div>
      </div>
      <div className="h-2 w-full" style={{ backgroundColor: "#DC2626" }} />
    </div>
  );
}
