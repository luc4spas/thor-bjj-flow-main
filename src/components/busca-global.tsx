/**
 * Busca global — Thor BJJ Flow (Fase 2 do plano UI/UX).
 *
 * Buscar aluno por nome, telefone ou matrícula de qualquer tela, com
 * atalho de teclado Ctrl+K (ou /) para focar. É o gesto mais
 * repetido da recepção e hoje exige navegar até a lista de alunos.
 *
 * Ao escolher um resultado, chama `onSelectAluno(id)` — quem usa o
 * componente decide o que abrir (a ficha do aluno).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fmtTelefone } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";

export interface BuscaGlobalAluno {
  id: string;
  nome: string;
  telefone: string | null;
  matricula: number | null;
  faixa: string;
}

export function BuscaGlobal({ onSelectAluno }: { onSelectAluno: (alunoId: string) => void }) {
  const [q, setQ] = useState("");
  const [aberto, setAberto] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const { data: alunos } = useQuery({
    queryKey: ["busca-global-alunos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alunos")
        .select("id,nome,telefone,matricula,faixa")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as BuscaGlobalAluno[];
    },
  });

  const resultados = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return [];
    const qTel = query.replace(/\D/g, "");
    return (alunos ?? [])
      .filter((a) => {
        const porNome = a.nome.toLowerCase().includes(query);
        const porTel = qTel !== "" && (a.telefone ?? "").replace(/\D/g, "").includes(qTel);
        const porMatricula = String(a.matricula ?? "").includes(query);
        return porNome || porTel || porMatricula;
      })
      .slice(0, 8);
  }, [q, alunos]);

  // Atalho global: Ctrl+K (ou Cmd+K) ou "/" foca a busca — exceto quando
  // o usuário já está digitando num campo.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null;
      const digitando = alvo && ["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setAberto(true);
      } else if (e.key === "/" && !digitando) {
        e.preventDefault();
        inputRef.current?.focus();
        setAberto(true);
      } else if (e.key === "Escape") {
        setAberto(false);
        inputRef.current?.blur();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Fecha o painel ao clicar fora.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function escolher(a: BuscaGlobalAluno) {
    setQ("");
    setAberto(false);
    inputRef.current?.blur();
    onSelectAluno(a.id);
  }

  return (
    <div ref={boxRef} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        value={q}
        placeholder="Buscar aluno por nome, telefone ou matrícula…"
        title="Busca global — atalho Ctrl+K ou /"
        aria-label="Busca global de alunos"
        className="pl-9 pr-16"
        onChange={(e) => { setQ(e.target.value); setAberto(true); setCursor(0); }}
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, resultados.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
          else if (e.key === "Enter" && resultados[cursor]) { e.preventDefault(); escolher(resultados[cursor]); }
        }}
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
        Ctrl K
      </kbd>
      {aberto && q.trim() !== "" && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg border bg-card shadow-lg">
          {resultados.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum aluno encontrado para “{q.trim()}”.</p>
          ) : (
            <ul>
              {resultados.map((a, i) => (
                <li key={a.id}>
                  <button
                    type="button"
                    className={["flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-muted/50", i === cursor ? "bg-muted/50" : ""].join(" ")}
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => escolher(a)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{a.nome}</span>
                      <span className="block text-xs text-muted-foreground">
                        {a.faixa}{a.matricula ? ` · Matrícula ${a.matricula}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{fmtTelefone(a.telefone)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="border-t px-4 py-1.5 text-[11px] text-muted-foreground">↑↓ para navegar · Enter para abrir a ficha · Esc para fechar</p>
        </div>
      )}
    </div>
  );
}
