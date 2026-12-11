import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/protected-route";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Activity, DoorOpen, HardDrive, Wifi, WifiOff, Users, Settings, UserPlus, Search, Camera, RefreshCcw, Clock, UserCheck, AlertTriangle, Maximize, LogIn, PlugZap, CalendarDays } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui-states";

export const Route = createFileRoute("/app/catraca")({
  component: () => (
    <ProtectedRoute allow={["owner", "admin"]}>
      <CatracaDashboard />
    </ProtectedRoute>
  ),
});

function CatracaDashboard() {
  const [deviceStatus, setDeviceStatus] = useState<boolean>(false);
  // Última vez que a catraca respondeu (ms desde epoch, null = nunca vista).
  const [lastSeenAt, setLastSeenAt] = useState<number | null>(null);
  const [testando, setTestando] = useState(false);
  const [activeTab, setActiveTab] = useState<"monitor" | "cadastro" | "config">("monitor");
  const [searchQuery, setSearchQuery] = useState("");
  const [alunosBusca, setAlunosBusca] = useState<any[]>([]);

  // Poll device status
  useEffect(() => {
    const checkStatus = async () => {
      try {
        const res = await fetch("http://localhost:3001/api/catraca/status");
        if (res.ok) {
          const data = await res.json();
          setDeviceStatus(data.connected);
          setLastSeenAt(typeof data.lastSeenAt === "number" ? data.lastSeenAt : null);
        } else {
          setDeviceStatus(false);
        }
      } catch (e) {
        setDeviceStatus(false);
      }
    };
    checkStatus();
    const interval = setInterval(checkStatus, 5000);
    return () => clearInterval(interval);
  }, []);

  // "Testar conexão": pergunta agora ao servidor da catraca e mostra o resultado.
  const testarConexao = async () => {
    setTestando(true);
    try {
      const res = await fetch("http://localhost:3001/api/catraca/status");
      if (!res.ok) throw new Error("sem resposta");
      const data = await res.json();
      setDeviceStatus(data.connected);
      setLastSeenAt(typeof data.lastSeenAt === "number" ? data.lastSeenAt : null);
      if (data.connected) {
        toast.success("Catraca respondendo — conexão OK.");
      } else {
        toast.error("Catraca não respondeu. Verifique se o servidor local (porta 3001) está rodando e se a catraca está ligada na rede (IP 10.0.0.4).");
      }
    } catch (e) {
      setDeviceStatus(false);
      toast.error("Não foi possível falar com o servidor da catraca (http://localhost:3001). Verifique se o app da catraca está aberto no PC servidor.");
    } finally {
      setTestando(false);
    }
  };

  const qc = useQueryClient();
  const [filtroFeed, setFiltroFeed] = useState("");
  const [periodoFeed, setPeriodoFeed] = useState<"hoje" | "7d" | "30d" | "todos">("hoje");
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Fetch recent checkins
  const { data: checkins, isLoading: loadingCheckins, refetch } = useQuery({
    queryKey: ["catraca-checkins"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("checkins")
        .select(`
          id, data_hora, origem, observacao, id_aluno,
          alunos ( nome, faixa, matricula )
        `)
        .order("data_hora", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });

  // Entradas de hoje (para os contadores do monitor)
  const hojeISO = new Date().toISOString().slice(0, 10);
  const { data: checkinsHoje, isLoading: loadingHoje } = useQuery({
    queryKey: ["catraca-checkins-hoje", hojeISO],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("checkins")
        .select("id, id_aluno, data_hora")
        .gte("data_hora", `${hojeISO}T00:00:00`)
        .lte("data_hora", `${hojeISO}T23:59:59`)
        .order("data_hora", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });

  const ultimoCheckin: any = (checkins ?? [])[0] ?? null;
  const ultimoAlunoId: string | undefined = ultimoCheckin?.id_aluno;

  // Status financeiro do último aluno que entrou (em dia / em atraso)
  const { data: financeiroUltimo } = useQuery({
    queryKey: ["catraca-financeiro-ultimo", ultimoAlunoId],
    enabled: !!ultimoAlunoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transacoes")
        .select("id")
        .eq("id_aluno", ultimoAlunoId!)
        .eq("tipo", "receita")
        .eq("status", "pendente")
        .lt("data_vencimento", hojeISO)
        .limit(1);
      if (error) throw error;
      return data ?? [];
    },
  });
  const ultimoEmAtraso = (financeiroUltimo ?? []).length > 0;

  const entradasHoje = checkinsHoje?.length ?? 0;
  const dentroAgora = useMemo(
    () => new Set((checkinsHoje ?? []).map((c: any) => c.id_aluno)).size,
    [checkinsHoje],
  );
  const feedFiltrado = useMemo(() => {
    const q = filtroFeed.trim().toLowerCase();
    const agora = new Date();
    const inicioDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
    const inicioPeriodo =
      periodoFeed === "hoje" ? inicioDia
      : periodoFeed === "7d" ? inicioDia - 6 * 24 * 3600 * 1000
      : periodoFeed === "30d" ? inicioDia - 29 * 24 * 3600 * 1000
      : 0;
    return (checkins ?? []).filter((c: any) => {
      if (new Date(c.data_hora).getTime() < inicioPeriodo) return false;
      if (!q) return true;
      return String((c.alunos as any)?.nome ?? "").toLowerCase().includes(q);
    });
  }, [checkins, filtroFeed, periodoFeed]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Subscribe to real-time checkins
  useEffect(() => {
    const channel = supabase
      .channel("checkins-feed")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "checkins" },
        () => {
          refetch();
          qc.invalidateQueries({ queryKey: ["catraca-checkins-hoje"] });
          toast.success("Novo acesso registrado!");
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [refetch, qc]);

  const handleOpenDoor = async () => {
    try {
      const res = await fetch("http://localhost:3001/api/catraca/open", { method: "POST" });
      if (res.ok) toast.success("Comando enviado para a catraca abrir a porta!");
      else toast.error("Erro: Catraca não está conectada.");
    } catch (e) {
      toast.error("Erro ao comunicar com o servidor da catraca.");
    }
  };

  const buscarAluno = async () => {
    if (!searchQuery || searchQuery.length < 2) return;
    try {
      const { data, error } = await supabase
        .from("alunos")
        .select("id, nome, cpf, matricula")
        .ilike("nome", `%${searchQuery}%`)
        .limit(5);
      if (error) throw error;
      setAlunosBusca(data || []);
    } catch (e) {
      toast.error("Erro ao buscar aluno");
    }
  };

  const [isEnrolling, setIsEnrolling] = useState(false);
  const [enrollStatus, setEnrollStatus] = useState("");
  const [enrollImage, setEnrollImage] = useState("");
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    // Polling do status do cadastro apenas se estiver matriculando
    if (!isEnrolling) return;
    
    const interval = setInterval(async () => {
      try {
        const res = await fetch("http://localhost:3001/api/catraca/enroll-status");
        const data = await res.json();
        
        if (data.msg) {
          setEnrollStatus(data.msg);
        }
        
        if (data.image) {
          setEnrollImage(`data:image/jpeg;base64,${data.image}`);
        }

        // Se cadastrou com sucesso (status 100 pode ser sucesso, ou algo similar)
        if (data.status === 100) {
          setIsEnrolling(false);
          toast.success("Facial cadastrada com sucesso!");
        }
      } catch (e) {
        console.error(e);
      }
    }, 1500);
    return () => clearInterval(interval);
  }, [isEnrolling]);

  const sincronizar = async () => {
    setIsSyncing(true);
    toast.info("Iniciando sincronização...");
    try {
      const res = await fetch("http://localhost:3001/api/catraca/sync", {
        method: "POST"
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message);
      } else {
        toast.error(data.message || "Erro ao sincronizar.");
      }
    } catch (e) {
      toast.error("Erro de rede ao sincronizar com a catraca.");
    } finally {
      setIsSyncing(false);
    }
  };

  const acionarCamera = async (aluno: any) => {
    let idParaEnviar = aluno.matricula;
    if (!idParaEnviar) {
      toast.warning("Aluno sem matrícula! Usando ID 999 para teste da câmera.");
      idParaEnviar = 999;
    }
    
    setEnrollStatus("Iniciando câmera...");
    setEnrollImage("");
    try {
      const res = await fetch("http://localhost:3001/api/catraca/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enrollid: idParaEnviar, name: aluno.nome })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message);
        setIsEnrolling(true);
      } else {
        toast.error(data.message || "Erro ao acionar câmera.");
      }
    } catch (e) {
      toast.error("Erro de rede ao comunicar com o servidor.");
    }
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] border-t overflow-hidden">
      {/* Sidebar */}
      <div className="w-64 border-r bg-muted/20 flex flex-col p-4 space-y-2">
        <h2 className="text-lg font-bold mb-4 tracking-tight px-2">Catraca Local</h2>
        <Button 
          variant={activeTab === "monitor" ? "secondary" : "ghost"} 
          className="justify-start gap-3"
          onClick={() => setActiveTab("monitor")}
        >
          <Activity className="h-4 w-4" /> Monitoramento
        </Button>
        <Button 
          variant={activeTab === "cadastro" ? "secondary" : "ghost"} 
          className="justify-start gap-3"
          onClick={() => setActiveTab("cadastro")}
        >
          <UserPlus className="h-4 w-4" /> Cadastrar Facial
        </Button>
        <Button 
          variant={activeTab === "alunos" ? "secondary" : "ghost"} 
          className="justify-start gap-3"
          onClick={() => setActiveTab("alunos")}
        >
          <Users className="h-4 w-4" /> Alunos & Faces
        </Button>
        <Button 
          variant={activeTab === "config" ? "secondary" : "ghost"} 
          className="justify-start gap-3"
          onClick={() => setActiveTab("config")}
        >
          <Settings className="h-4 w-4" /> Configurações
        </Button>

        <div className="flex-1" />

        <Button
          variant="outline"
          className="justify-start gap-3 mt-auto"
          onClick={sincronizar}
          disabled={isSyncing}
        >
          <RefreshCcw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing ? "Sincronizando..." : "Sincronizar Catraca"}
        </Button>

        <div className="mt-auto pt-6 px-2">
          <div className="flex items-center gap-3">
            {deviceStatus ? (
              <div className="h-3 w-3 bg-green-500 rounded-full animate-pulse" />
            ) : (
              <div className="h-3 w-3 bg-red-500 rounded-full" />
            )}
            <span className="text-sm font-medium">
              {deviceStatus ? "Catraca Online" : "Offline"}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content — tema escuro igual ao resto do sistema (Fase 1) */}
      <div className="flex-1 overflow-auto bg-background p-6">
        
        {activeTab === "monitor" && (
          <div className="max-w-6xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Monitoramento ao Vivo</h1>
                <p className="text-muted-foreground text-sm">Quem entrou, quando entrou e se está em dia. Atualiza sozinho a cada acesso.</p>
              </div>
              <div className="flex gap-2">
                <Button onClick={toggleFullscreen} variant="outline" className="gap-2">
                  <Maximize className="h-4 w-4" />
                  {isFullscreen ? "Sair da tela cheia" : "Tela cheia (TV / portaria)"}
                </Button>
                <Button onClick={handleOpenDoor} className="gap-2 bg-green-600 hover:bg-green-700">
                  <DoorOpen className="h-4 w-4" />
                  Liberar Acesso Manual
                </Button>
              </div>
            </div>

            {/* Cartão de saúde da catraca (Fase 1) */}
            <Card className={deviceStatus ? "border-green-500/40" : "border-red-500/50"}>
              <CardContent className="flex flex-wrap items-center gap-4 p-4">
                <div className="flex items-center gap-3">
                  {deviceStatus ? (
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-green-500/15"><Wifi className="h-5 w-5 text-green-500" /></span>
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/15"><WifiOff className="h-5 w-5 text-red-500" /></span>
                  )}
                  <div>
                    <p className="font-semibold">{deviceStatus ? "Catraca online" : "Catraca offline"}</p>
                    <p className="text-xs text-muted-foreground">IP 10.0.0.4 · servidor local na porta 3001</p>
                  </div>
                </div>
                <div className="text-sm">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Última conexão</p>
                  <p className="font-medium">
                    {lastSeenAt
                      ? new Date(lastSeenAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
                      : "Nunca vista desde que o servidor subiu"}
                  </p>
                </div>
                <div className="text-sm">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">Último acesso</p>
                  <p className="font-medium">
                    {ultimoCheckin
                      ? `${new Date(ultimoCheckin.data_hora).toLocaleDateString("pt-BR")} às ${new Date(ultimoCheckin.data_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
                      : "Nenhum acesso registrado"}
                  </p>
                </div>
                <Button onClick={testarConexao} disabled={testando} variant="outline" className="ml-auto gap-2">
                  <PlugZap className="h-4 w-4" />
                  {testando ? "Testando…" : "Testar conexão"}
                </Button>
              </CardContent>
              {!deviceStatus && (
                <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                  Se a catraca estiver offline: confira se o app da catraca está aberto no PC servidor, se a catraca está ligada e no mesmo Wi-Fi/rede (IP 10.0.0.4) e toque em “Testar conexão” novamente.
                </p>
              )}
            </Card>

            {/* Contadores */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    {deviceStatus ? <Wifi className="h-4 w-4 text-green-500" /> : <WifiOff className="h-4 w-4 text-red-500" />}
                    Catraca
                  </p>
                  <p className="mt-1 text-2xl font-bold">{deviceStatus ? "Online" : "Offline"}</p>
                  <p className="text-xs text-muted-foreground">IP 10.0.0.4 · porta 3001</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-2"><LogIn className="h-4 w-4" /> Entradas hoje</p>
                  {loadingHoje ? <Skeleton className="mt-1 h-8 w-16" /> : <p className="mt-1 text-2xl font-bold">{entradasHoje}</p>}
                  <p className="text-xs text-muted-foreground">passagens registradas hoje</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-2"><UserCheck className="h-4 w-4" /> Dentro agora</p>
                  {loadingHoje ? <Skeleton className="mt-1 h-8 w-16" /> : <p className="mt-1 text-2xl font-bold">{dentroAgora}</p>}
                  <p className="text-xs text-muted-foreground">alunos distintos que entraram hoje</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-2"><Clock className="h-4 w-4" /> Última entrada</p>
                  {loadingCheckins ? <Skeleton className="mt-1 h-8 w-20" /> : (
                    <p className="mt-1 text-2xl font-bold">
                      {ultimoCheckin ? new Date(ultimoCheckin.data_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "--:--"}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground truncate">{(ultimoCheckin?.alunos as any)?.nome ?? "Nenhum acesso ainda"}</p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-5">
              {/* Último que entrou — confirmação rosto + nome */}
              <Card className={`lg:col-span-2 shadow-sm ${ultimoCheckin ? (ultimoEmAtraso ? "border-red-300" : "border-green-300") : ""}`}>
                <CardHeader className="pb-3 border-b bg-muted/10">
                  <CardTitle className="text-lg font-medium flex items-center gap-2">
                    <UserCheck className="h-5 w-5 text-primary" />
                    Último que entrou
                  </CardTitle>
                  <CardDescription>Confirme o rosto com o nome na tela do computador.</CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                  {loadingCheckins ? (
                    <div className="space-y-4">
                      <div className="flex items-center gap-4">
                        <Skeleton className="h-20 w-20 rounded-full" />
                        <div className="flex-1 space-y-2"><Skeleton className="h-6 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>
                      </div>
                      <Skeleton className="h-8 w-full" />
                    </div>
                  ) : !ultimoCheckin ? (
                    <p className="text-sm text-muted-foreground text-center py-8">Nenhum acesso registrado ainda.</p>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex items-center gap-4">
                        <div className="h-20 w-20 shrink-0 bg-primary/10 rounded-full flex items-center justify-center text-primary font-bold text-3xl">
                          {((ultimoCheckin.alunos as any)?.nome?.[0]) || "?"}
                        </div>
                        <div className="min-w-0">
                          <p className="text-2xl font-bold leading-tight truncate">{(ultimoCheckin.alunos as any)?.nome || "Aluno Desconhecido"}</p>
                          <p className="text-sm text-muted-foreground">
                            Faixa {(ultimoCheckin.alunos as any)?.faixa ?? "—"}
                            {(ultimoCheckin.alunos as any)?.matricula ? ` · Matrícula ${(ultimoCheckin.alunos as any).matricula}` : ""}
                          </p>
                          <p className="text-lg font-mono font-semibold mt-1">
                            {new Date(ultimoCheckin.data_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-medium">Liberado</span>
                        <span className="px-3 py-1 bg-muted rounded-full text-sm font-medium">{ultimoCheckin.origem === "catraca" ? "Catraca facial" : ultimoCheckin.origem}</span>
                        {ultimoEmAtraso ? (
                          <span className="px-3 py-1 bg-red-100 text-red-700 rounded-full text-sm font-medium flex items-center gap-1"><AlertTriangle className="h-4 w-4" /> Em atraso</span>
                        ) : (
                          <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-medium">Em dia</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Sem foto de cadastro ainda no sistema — a foto do aluno vai aparecer aqui quando o cadastro com foto for salvo. Por enquanto a confirmação é pelo nome, faixa e matrícula.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Feed ao vivo */}
              <Card className="lg:col-span-3 shadow-sm">
                <CardHeader className="pb-3 border-b bg-muted/10">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle className="text-lg font-medium flex items-center gap-2">
                      <Activity className="h-5 w-5 text-primary" />
                      Feed de Passagens
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select value={periodoFeed} onValueChange={(v) => setPeriodoFeed(v as typeof periodoFeed)}>
                        <SelectTrigger className="w-[150px]" aria-label="Período do feed">
                          <CalendarDays className="mr-2 h-4 w-4 text-muted-foreground" />
                          <SelectValue placeholder="Período" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="hoje">Hoje</SelectItem>
                          <SelectItem value="7d">Últimos 7 dias</SelectItem>
                          <SelectItem value="30d">Últimos 30 dias</SelectItem>
                          <SelectItem value="todos">Todos (últimos 200)</SelectItem>
                        </SelectContent>
                      </Select>
                      <div className="relative w-full sm:w-64">
                        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          placeholder="Buscar por nome..."
                          value={filtroFeed}
                          onChange={(e) => setFiltroFeed(e.target.value)}
                          className="pl-9"
                        />
                      </div>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y max-h-[480px] overflow-y-auto">
                    {loadingCheckins && (
                      <div className="space-y-3 p-4">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <div key={i} className="flex items-center gap-4">
                            <Skeleton className="h-10 w-10 rounded-full" />
                            <div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
                            <Skeleton className="h-4 w-16" />
                          </div>
                        ))}
                      </div>
                    )}
                    {!loadingCheckins && feedFiltrado.length === 0 && (
                      <EmptyState
                        title="Nenhum acesso encontrado."
                        hint={filtroFeed || periodoFeed !== "todos"
                          ? "Tente outro nome ou amplie o período do filtro."
                          : "Ainda não há passagens registradas na catraca."}
                      />
                    )}
                    {!loadingCheckins && feedFiltrado.map((c: any) => (
                      <div key={c.id} className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors gap-3">
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="h-10 w-10 shrink-0 bg-primary/10 rounded-full flex items-center justify-center text-primary font-bold">
                            {((c.alunos as any)?.nome?.[0]) || "?"}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">{(c.alunos as any)?.nome || "Aluno Desconhecido"}</p>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                              <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded-full font-medium">Liberado</span>
                              <span>{(c.alunos as any)?.faixa ? `Faixa ${(c.alunos as any).faixa}` : "Catraca Local"}</span>
                              {c.observacao ? <span className="truncate">· {c.observacao}</span> : null}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm text-foreground font-medium font-mono">
                            {new Date(c.data_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(c.data_hora).toLocaleDateString("pt-BR")}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {activeTab === "cadastro" && (
          <div className="max-w-2xl space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Cadastro Biométrico</h1>
              <p className="text-muted-foreground text-sm">Busque o aluno para abrir a câmera da catraca e registrar o rosto.</p>
            </div>

            <Card className="shadow-sm">
              <CardContent className="p-6 space-y-6">
                <div className="flex gap-3">
                  <Input 
                    placeholder="Nome do aluno..." 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && buscarAluno()}
                    className="flex-1"
                  />
                  <Button onClick={buscarAluno} variant="secondary">
                    <Search className="h-4 w-4 mr-2" /> Buscar
                  </Button>
                </div>

                {alunosBusca.length > 0 && (
                  <div className="border rounded-lg divide-y">
                    {alunosBusca.map(aluno => (
                      <div key={aluno.id} className="p-4 flex flex-col hover:bg-muted/30">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-medium">{aluno.nome}</p>
                            <p className="text-sm text-muted-foreground">Matrícula: {aluno.matricula || "Sem matrícula"}</p>
                          </div>
                          <Button 
                            onClick={() => acionarCamera(aluno)}
                            disabled={isEnrolling}
                            className="gap-2"
                          >
                            <Camera className="h-4 w-4" /> 
                            {isEnrolling ? "Aguardando..." : "Capturar"}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                
                {/* Status do Cadastro (Aparece ao clicar em Capturar) */}
                {(isEnrolling || enrollStatus || enrollImage) && (
                  <div className="mt-6 p-6 border rounded-lg bg-muted/20 flex flex-col items-center justify-center space-y-4">
                    {enrollStatus && (
                      <p className="text-lg font-medium animate-pulse">{enrollStatus}</p>
                    )}
                    {enrollImage ? (
                      <div className="rounded-xl overflow-hidden border-4 border-green-500 shadow-xl">
                        <img src={enrollImage} alt="Rosto Cadastrado" className="w-48 h-48 object-cover" />
                      </div>
                    ) : (
                      isEnrolling && (
                        <div className="w-48 h-48 bg-muted rounded-xl border-2 border-dashed flex items-center justify-center flex-col">
                          <Camera className="h-10 w-10 text-muted-foreground mb-2 animate-bounce" />
                          <span className="text-xs text-muted-foreground text-center px-4">Aguardando câmera...</span>
                        </div>
                      )
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === "config" && (
          <div className="max-w-2xl space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Configurações do Hardware</h1>
              <p className="text-muted-foreground text-sm">Status da comunicação com o equipamento físico.</p>
            </div>
            
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg">Catraca AI-Face</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-muted/50 rounded-lg">
                  <div>
                    <p className="font-medium">Status da Conexão</p>
                    <p className="text-sm text-muted-foreground">O computador está sondando a catraca localmente (IP 10.0.0.4).</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Última conexão:{" "}
                      {lastSeenAt
                        ? new Date(lastSeenAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
                        : "nunca vista desde que o servidor subiu"}
                    </p>
                  </div>
                  {deviceStatus ? (
                    <Wifi className="h-6 w-6 text-green-500" />
                  ) : (
                    <WifiOff className="h-6 w-6 text-red-500" />
                  )}
                </div>
                <Button onClick={testarConexao} disabled={testando} variant="outline" className="gap-2">
                  <PlugZap className="h-4 w-4" />
                  {testando ? "Testando…" : "Testar conexão"}
                </Button>
                {!deviceStatus && (
                  <p className="text-sm text-muted-foreground">
                    Se a catraca estiver offline: confira se o app da catraca está aberto no PC servidor, se a catraca está ligada e no mesmo Wi-Fi/rede (IP 10.0.0.4) e toque em “Testar conexão” novamente.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

      </div>
    </div>
  );
}
