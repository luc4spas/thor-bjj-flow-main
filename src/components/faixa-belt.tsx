/**
 * Faixa do aluno desenhada como ela é de verdade (Fase 3, item 3).
 *
 * Referência visual: faixa na cor do aluno, com a ponta na extremidade
 * e as listras brancas dos graus. Faixas coloridas (Branca, Cinza,
 * Amarela, Laranja, Verde, Azul, Roxa, Marrom) levam ponta PRETA;
 * a faixa Preta leva ponta VERMELHA (#DC2626), como no jiu-jitsu.
 *
 * Versão compacta para a lista: um pedaço da faixa com a ponta e as
 * listras, ao lado do nome e dos graus. `size="md"` para a ficha.
 */

import { corFaixa } from "@/lib/faixas";

const MAX_GRAUS = 6;

export function FaixaBelt({
  faixa,
  graus,
  size = "sm",
  showLabel = true,
}: {
  faixa: string | null | undefined;
  graus?: number | null;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
}) {
  const nome = faixa ?? "—";
  const nGraus = Math.max(0, Math.min(MAX_GRAUS, Math.round(graus ?? 0)));
  const isPreta = (faixa ?? "").toLowerCase() === "preta";
  const corPonta = isPreta ? "#DC2626" : "#111111";
  const corCorpo = corFaixa(faixa);

  const dims =
    size === "lg"
      ? { h: "h-[26px]", w: "w-[188px]", tip: "w-[42px]", stripe: "w-[4px]" }
      : size === "md"
      ? { h: "h-[18px]", w: "w-[132px]", tip: "w-[30px]", stripe: "w-[3px]" }
      : { h: "h-[13px]", w: "w-[92px]", tip: "w-[21px]", stripe: "w-[2px]" };

  return (
    <span className="inline-flex items-center gap-2" title={`Faixa ${nome}${nGraus ? ` · ${nGraus} grau(s)` : ""}`}>
      <span
        className={[
          "relative inline-flex shrink-0 overflow-hidden rounded-[2px] border border-black/40",
          dims.h,
          dims.w,
        ].join(" ")}
        style={{ backgroundColor: corCorpo }}
        role="img"
        aria-label={`Faixa ${nome}${nGraus ? `, ${nGraus} grau(s)` : ""}`}
      >
        {/* Textura do tecido: listras horizontais sutis */}
        <span
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "repeating-linear-gradient(to bottom, rgba(0,0,0,0.10) 0px, rgba(0,0,0,0.10) 1px, transparent 1px, transparent 4px)",
          }}
        />
        {/* Ponta da faixa com as listras dos graus */}
        <span
          className={["absolute right-0 top-0 flex h-full items-stretch justify-center gap-[3px] border-l border-black/50 py-[2px]", dims.tip].join(" ")}
          style={{ backgroundColor: corPonta }}
        >
          {Array.from({ length: nGraus }).map((_, i) => (
            <span key={i} className={["bg-white", dims.stripe].join(" ")} />
          ))}
        </span>
      </span>
      {showLabel && (
        <span className="whitespace-nowrap text-sm">
          {nome}
          {nGraus ? <span className="text-muted-foreground"> · {nGraus}º</span> : null}
        </span>
      )}
    </span>
  );
}
