import { createFileRoute, Outlet, Navigate, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useAuth, type AppRole } from "@/lib/auth-context";
import { LayoutDashboard, Users, Wallet, BarChart3, Settings, LogOut, ShieldCheck, CalendarCheck, FileText, UserPlus, CalendarDays, Award, ClipboardList, ShoppingBag, Ellipsis } from "lucide-react";
import logo from "@/assets/thor-logo.jpg";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { BuscaGlobal } from "@/components/busca-global";
import { AlunoFichaDialog } from "@/components/aluno-ficha-dialog";
import { useState } from "react";

export const Route = createFileRoute("/app")({
  component: AppLayout,
});

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: AppRole[];
}

const NAV: NavItem[] = [
  { to: "/app/dashboard", label: "Início", icon: LayoutDashboard, roles: ["owner", "admin"] },
  { to: "/app/alunos", label: "Alunos", icon: Users, roles: ["owner", "admin", "instructor"] },
  { to: "/app/experimentais", label: "Experimentais", icon: UserPlus, roles: ["owner", "admin"] },
  { to: "/app/cadastros", label: "Cadastros", icon: ClipboardList, roles: ["owner", "admin"] },
  { to: "/app/contratos", label: "Contratos", icon: FileText, roles: ["owner", "admin"] },
  { to: "/app/turmas", label: "Turmas", icon: CalendarDays, roles: ["owner", "admin"] },
  { to: "/app/frequencia", label: "Frequência", icon: CalendarCheck, roles: ["owner", "admin", "instructor"] },
  { to: "/app/graduacao", label: "Graduação", icon: Award, roles: ["owner", "admin"] },
  { to: "/app/catraca", label: "Catraca", icon: ShieldCheck, roles: ["owner", "admin", "instructor"] },
  { to: "/app/financeiro", label: "Financeiro", icon: Wallet, roles: ["owner", "admin"] },
  { to: "/app/loja", label: "Loja", icon: ShoppingBag, roles: ["owner", "admin"] },
  { to: "/app/relatorios", label: "Relatórios", icon: BarChart3, roles: ["owner", "admin"] },
  { to: "/app/usuarios", label: "Usuários", icon: Users, roles: ["owner", "admin"] },
  { to: "/app/configuracoes", label: "Configurações", icon: Settings, roles: ["owner", "admin"] },
];

/**
 * Navegação inferior do celular (Fase 4): as 4 seções principais na
 * barra fixa e o restante no menu "Mais". A ordem preferida é Início,
 * Alunos, Financeiro e Catraca; quando o papel não tem acesso a alguma
 * delas (ex.: instrutor não vê Início nem Financeiro), o lugar é
 * preenchido pela próxima seção disponível na ordem do menu, para a
 * barra nunca ficar com menos de 4 itens sem motivo.
 */
const MOBILE_PRIMARY_ORDER = ["/app/dashboard", "/app/alunos", "/app/financeiro", "/app/catraca"];

function AppLayout() {
  const { user, role, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [fichaGlobalId, setFichaGlobalId] = useState<string | null>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">Carregando…</div>;
  if (!user) return <Navigate to="/login" />;

  const items = NAV.filter((n) => role && n.roles.includes(role));
  const primary: NavItem[] = [];
  for (const to of MOBILE_PRIMARY_ORDER) {
    const item = items.find((n) => n.to === to);
    if (item) primary.push(item);
  }
  for (const item of items) {
    if (primary.length >= 4) break;
    if (!primary.includes(item)) primary.push(item);
  }

  async function sair() {
    await signOut();
    navigate({ to: "/login" });
  }

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-4 lg:flex">
        <div className="flex items-center gap-3 px-2 py-3">
          <img src={logo} alt="Thor BJJ" className="h-10 w-10 rounded-full ring-2 ring-primary/40" />
          <div>
            <p className="text-sm font-bold leading-tight">THOR BJJ</p>
            <p className="text-xs text-muted-foreground">Cabo Frio · RJ</p>
          </div>
        </div>

        <nav className="mt-6 flex flex-1 flex-col gap-1">
          {items.map((item) => {
            const active = pathname.startsWith(item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={[
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-sidebar-foreground hover:bg-sidebar-accent",
                ].join(" ")}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-4 rounded-md border border-sidebar-border bg-sidebar-accent/40 p-3">
          <p className="truncate text-xs font-medium">{user.email}</p>
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{role}</p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 w-full justify-start text-xs"
            onClick={sair}
          >
            <LogOut className="mr-2 h-3 w-3" /> Sair
          </Button>
        </div>
      </aside>

      <main className="flex-1 overflow-x-hidden">
        {/* Barra superior (desktop): busca global — Ctrl+K ou / para focar */}
        <div className="sticky top-0 z-30 hidden items-center gap-4 border-b border-border bg-card/95 px-6 py-3 backdrop-blur lg:flex">
          <BuscaGlobal onSelectAluno={(id) => setFichaGlobalId(id)} />
          <span className="ml-auto text-xs text-muted-foreground">
            Busca global: Ctrl+K ou <kbd className="rounded border bg-muted px-1">/</kbd>
          </span>
        </div>
        {/* Barra superior (celular): só marca e sair — a navegação fica na barra inferior */}
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-card px-3 py-3 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <img src={logo} alt="Thor BJJ" className="h-8 w-8 shrink-0 rounded-full" />
            <span className="truncate text-sm font-bold">THOR BJJ ERP</span>
          </div>
          <Button variant="ghost" size="sm" className="min-h-11 min-w-11" onClick={sair} aria-label="Sair">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
        <div className="p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8">
          <Outlet />
        </div>
      </main>

      {/* Barra inferior (celular): navegação estilo aplicativo. O menu lateral de desktop fica só no desktop. */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Navegação principal">
        {primary.map((item) => {
          const active = pathname.startsWith(item.to);
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? "page" : undefined}
              className={[
                "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] leading-none transition-colors",
                active ? "font-semibold text-primary" : "text-muted-foreground",
              ].join(" ")}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </Link>
          );
        })}
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <button
              type="button"
              aria-label="Abrir mais seções"
              className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] leading-none text-muted-foreground"
            >
              <Ellipsis className="h-5 w-5" />
              Mais
            </button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl bg-sidebar p-4">
            <div className="flex items-center gap-3 py-2">
              <img src={logo} alt="Thor BJJ" className="h-9 w-9 rounded-full ring-2 ring-primary/40" />
              <div>
                <p className="text-sm font-bold leading-tight">THOR BJJ</p>
                <p className="text-xs text-muted-foreground">Cabo Frio · RJ</p>
              </div>
            </div>
            <div className="mt-4">
              <BuscaGlobal onSelectAluno={(id) => { setMenuOpen(false); setFichaGlobalId(id); }} />
            </div>
            <nav className="mt-4 flex flex-col gap-1" aria-label="Todas as seções">
              {items.map((item) => {
                const active = pathname.startsWith(item.to);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMenuOpen(false)}
                    className={[
                      "flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors",
                      active ? "bg-primary/15 font-medium text-primary" : "text-sidebar-foreground hover:bg-sidebar-accent",
                    ].join(" ")}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="mt-6 rounded-md border border-sidebar-border bg-sidebar-accent/40 p-3">
              <p className="truncate text-xs font-medium">{user.email}</p>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{role}</p>
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 min-h-11 w-full justify-start text-xs"
                onClick={sair}
              >
                <LogOut className="mr-2 h-3 w-3" /> Sair
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      </nav>

      {/* Ficha do aluno aberta pela busca global (de qualquer tela) */}
      <AlunoFichaDialog
        alunoId={fichaGlobalId}
        open={!!fichaGlobalId}
        onOpenChange={(v) => { if (!v) setFichaGlobalId(null); }}
      />
    </div>
  );
}
