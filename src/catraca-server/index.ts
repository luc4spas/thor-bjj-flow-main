import { WebSocketServer, WebSocket } from "ws";
import express from "express";
import cors from "cors";
import http from "http";
import os from "os";
import fs from "fs";
import path from "path";
import open from "open";
import { handleMessage } from "./handlers";
import { supabase, loginSupabase } from "./db";

const PORT = 3001;
const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

app.use((req, res, next) => {
  console.log(`[HTTP] ${req.method} ${req.url}`);
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

let activeDevice: WebSocket | null = null;
let deviceIp: string | null = null;

// Caminho lido na hora da requisição, não no carregamento do módulo:
// APP_CONFIG_PATH só é definido pelo electron-main depois do import,
// e é o userData (%APPDATA%/Thor BJJ Catraca/config.json) — sobrevive ao rebuild,
// ao contrário de win-unpacked/config.json, que o build novo substitui.
function getConfigPath() {
  return process.env.APP_CONFIG_PATH || path.join(process.cwd(), "config.json");
}

// ---- Monitor local (v7) ----
// A tela /monitor NÃO depende mais do Supabase para mostrar quem entrou.
// Cada passagem que a catraca reporta no polling é guardada aqui, em
// memória, e num arquivo monitor-hoje.json ao lado do config.json
// (userData no app empacotado, raiz do projeto no dev) — sobrevive a
// reiniciar a página, e o arquivo sobrevive a reiniciar o servidor.
// O Supabase continua recebendo o check-in em segundo plano (insertCheckin),
// para o histórico na web, mas se ele falhar / o login cair, a tela local
// continua funcionando.
type LocalPassage = {
  id: string;
  data_hora: string;
  origem: string;
  observacao: string;
  id_aluno: any;
  alunos: { nome: string; faixa: string | null; matricula: string };
  fotoUrl: string | null;
};
let localPassages: LocalPassage[] = [];

function localFilePath() {
  try {
    return path.join(path.dirname(getConfigPath()), "monitor-hoje.json");
  } catch {
    return path.join(process.cwd(), "monitor-hoje.json");
  }
}

function loadLocalPassages() {
  try {
    const f = localFilePath();
    if (!fs.existsSync(f)) return;
    const parsed = JSON.parse(fs.readFileSync(f, "utf8"));
    const hoje = new Date().toISOString().slice(0, 10);
    if (parsed.date !== hoje) return; // só vale o dia de hoje
    localPassages = (parsed.checkins || [])
      .filter((c: any) => String(c.data_hora).slice(0, 10) === hoje)
      .slice(0, 50);
    if (localPassages.length) console.log(`[MONITOR LOCAL] ${localPassages.length} passagem(ns) de hoje restaurada(s) do arquivo local.`);
  } catch (e: any) {
    console.error("[MONITOR LOCAL] não consegui ler o arquivo local:", e.message);
  }
}

function saveLocalPassages() {
  try {
    const hoje = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(localFilePath(), JSON.stringify({ date: hoje, checkins: localPassages }, null, 2));
  } catch (e: any) {
    console.error("[MONITOR LOCAL] não consegui salvar o arquivo local:", e.message);
  }
}

async function addLocalPassage(record: any) {
  const time = record.time || new Date().toISOString();
  const matricula = String(record.enrollid || "");
  if (localPassages.some((c) => c.data_hora === time && c.alunos.matricula === matricula)) return;
  // Nome/faixa: tenta o Supabase (melhor esforço); se falhar, usa o nome
  // que a própria catraca devolve no registro (setuserinfo).
  let aluno: any = null;
  try {
    const db = await import("./db.js");
    const client = db.getSupabase();
    if (client) {
      const { data } = await client
        .from("alunos")
        .select("id, nome, faixa, matricula")
        .eq("matricula", matricula)
        .limit(1)
        .maybeSingle();
      aluno = data || null;
    }
  } catch {}
  const nome = aluno?.nome || record.name || `Aluno ${matricula}`;
  localPassages.unshift({
    id: `local-${Date.now()}-${matricula}`,
    data_hora: time,
    origem: "catraca",
    observacao: "Acesso via catraca (local)",
    id_aluno: aluno?.id || null,
    alunos: { nome, faixa: aluno?.faixa || null, matricula: aluno?.matricula || matricula },
    fotoUrl: fotoUrlFor(aluno?.matricula || matricula),
  });
  localPassages = localPassages.slice(0, 50);
  saveLocalPassages();
}

loadLocalPassages();

// ---- Foto do aluno para o monitor (v10) ----
// A imagem da captura facial vem da própria catraca (checkregstatus
// devolve image em base64). O servidor passa a vigiar o cadastro facial
// e salva a última imagem vista em fotos-alunos/<matricula>.jpg, ao lado
// do config.json. O monitor mostra essa foto no card "Último que entrou"
// e no feed, em vez da inicial do nome. Alunos já cadastrados antes
// disso não têm foto salva — precisam refazer a facial uma vez.
function fotoDir() {
  return path.join(path.dirname(getConfigPath()), "fotos-alunos");
}
function fotoPath(matricula: string) {
  const safe = String(matricula || "").replace(/[^0-9A-Za-z_-]/g, "");
  return path.join(fotoDir(), safe + ".jpg");
}
function fotoUrlFor(matricula: string | null | undefined) {
  if (!matricula) return null;
  try {
    return fs.existsSync(fotoPath(String(matricula))) ? "/api/aluno-foto/" + encodeURIComponent(String(matricula)) : null;
  } catch {
    return null;
  }
}
function saveAlunoFoto(matricula: string, base64: string) {
  try {
    fs.mkdirSync(fotoDir(), { recursive: true });
    fs.writeFileSync(fotoPath(matricula), Buffer.from(base64, "base64"));
    console.log(`[FOTO] Foto do aluno ${matricula} salva para o monitor.`);
    return true;
  } catch (e: any) {
    console.error("[FOTO] não consegui salvar a foto:", e.message);
    return false;
  }
}

// Vigia o cadastro facial no servidor: a cada 1,5s pergunta o status à
// catraca, guarda a última imagem vista e, quando o status chega a 100
// (cadastro concluído), salva a foto. Funciona para o cadastro feito
// pela tela local e pela web, porque os dois chamam /api/catraca/enroll.
let enrollWatcher: any = null;
function startEnrollFotoWatcher(enrollid: string) {
  if (enrollWatcher) clearInterval(enrollWatcher);
  let lastImage: string | null = null;
  let tries = 0;
  enrollWatcher = setInterval(async () => {
    tries++;
    if (tries > 40) { // ~60s sem concluir: desiste
      clearInterval(enrollWatcher);
      enrollWatcher = null;
      return;
    }
    try {
      const res = await fetch("http://10.0.0.4/api", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cookie": "pwd=123; deviceid=1;" },
        body: JSON.stringify({ cmd: "checkregstatus", password: "123" }),
        signal: AbortSignal.timeout(2000),
      });
      const data: any = await res.json();
      if (data.image) lastImage = data.image;
      if (data.status === 100) {
        clearInterval(enrollWatcher);
        enrollWatcher = null;
        if (lastImage) saveAlunoFoto(enrollid, lastImage);
        else console.log("[FOTO] Facial concluída, mas a catraca não devolveu imagem para salvar.");
      }
    } catch {}
  }, 1500);
}


// HTTP API Endpoints for frontend (Vite)
// (status da catraca é definido mais abaixo, pelo polling HTTP: lastSeenAt)
app.post("/api/catraca/open", async (req, res) => {
  // Alterado para utilizar a API HTTP da catraca diretamente (bypass do WebSocket)
  const catracaIp = "10.0.0.4"; // IP Fixo da Catraca para testes
  const pwd = "123";

  try {
    const response = await fetch(`http://${catracaIp}/api`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Cookie': `pwd=${pwd}; deviceid=1;` 
      },
      body: JSON.stringify({ cmd: 'opendoor', doornum: 1, password: pwd })
    });

    const data = await response.json();
    
    if (data.result === true) {
      res.json({ success: true, message: "Comando HTTP enviado e porta aberta!" });
    } else {
      res.status(400).json({ success: false, message: "Catraca respondeu, mas falhou: " + JSON.stringify(data) });
    }
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Erro de rede ao falar com a catraca: " + error.message });
  }
});

app.post("/api/catraca/face", (req, res) => {
  const { enrollid, name, base64 } = req.body;
  if (!enrollid || !base64) {
    return res.status(400).json({ success: false, message: "Falta enrollid ou base64." });
  }
  if (activeDevice && activeDevice.readyState === WebSocket.OPEN) {
    const payload = {
      cmd: "setuserinfo",
      enrollid: Number(enrollid),
      name: name || `Aluno ${enrollid}`,
      backupnum: 50,
      admin: 0,
      record: base64,
    };
    activeDevice.send(JSON.stringify(payload));
    res.json({ success: true, message: "Foto enviada para a catraca." });
  } else {
    res.status(400).json({ success: false, message: "Catraca não conectada." });
  }
});

// Local GUI Endpoints
app.get("/api/sys/ip", (req, res) => {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]!) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  res.json({ ips });
});

app.get("/api/sys/config", (req, res) => {
  let conf = { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" };
  if (fs.existsSync(getConfigPath())) {
    try {
      conf = JSON.parse(fs.readFileSync(getConfigPath(), "utf8"));
    } catch (e) {}
  }
  res.json(conf);
});

app.post("/api/sys/config", (req, res) => {
  const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = req.body;
  try {
    fs.writeFileSync(getConfigPath(), JSON.stringify({ VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY }, null, 2));
    res.json({ success: true });
    // Note: requires restart to apply in db.ts since it's loaded once, but for simplicity we just save it.
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post("/api/sys/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const data = await loginSupabase(email, password);
    res.json({ success: true, user: data.user });
  } catch (e: any) {
    res.status(401).json({ success: false, error: e.message });
  }
});

app.get("/api/sys/alunos", async (req, res) => {
  const { search } = req.query;
  if (!search || typeof search !== 'string') return res.json([]);
  
  try {
    const db = await import("./db.js");
    const { data, error } = await db.getSupabase()!
      .from('alunos')
      .select('id, nome, matricula')
      .ilike('nome', `%${search}%`)
      .limit(10);
      
    if (error) throw error;
    res.json(data || []);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/login", (req, res) => {
  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Login - Servidor Catraca</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <style>body { background-color: #f3f4f6; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; }</style>
</head>
<body class="p-8 flex items-center justify-center min-h-screen">
    <div class="max-w-md w-full bg-white p-8 rounded-xl shadow-sm border border-gray-100">
        <h1 class="text-2xl font-bold text-gray-800 text-center mb-2">Thor BJJ Flow</h1>
        <p class="text-gray-500 text-center mb-6">Acesso ao Servidor da Catraca</p>
        
        <form id="login-form" class="space-y-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">E-mail</label>
                <input type="email" id="email" required class="w-full px-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-blue-500 outline-none" placeholder="admin@thorbjj.com">
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Senha</label>
                <input type="password" id="password" required class="w-full px-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-blue-500 outline-none">
            </div>
            <button type="submit" id="btn-login" class="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2 px-4 rounded-md text-sm transition-colors mt-2">
                Entrar
            </button>
            <p id="error-msg" class="text-sm text-red-500 hidden text-center mt-2"></p>
        </form>
    </div>

    <script>
        document.getElementById('login-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const email = document.getElementById('email').value;
            const password = document.getElementById('password').value;
            const btn = document.getElementById('btn-login');
            const errorMsg = document.getElementById('error-msg');
            
            btn.disabled = true;
            btn.textContent = "Autenticando...";
            errorMsg.classList.add('hidden');
            
            fetch('/api/sys/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            })
            .then(r => r.json())
            .then(d => {
                if(d.success) {
                    window.location.href = '/config';
                } else {
                    errorMsg.textContent = d.error || "E-mail ou senha inválidos.";
                    errorMsg.classList.remove('hidden');
                    btn.disabled = false;
                    btn.textContent = "Entrar";
                }
            })
            .catch(err => {
                errorMsg.textContent = "Erro de conexão.";
                errorMsg.classList.remove('hidden');
                btn.disabled = false;
                btn.textContent = "Entrar";
            });
        });
    </script>
</body>
</html>`;
  res.send(html);
});

// Local GUI HTML
app.get("/config", (req, res) => {
  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Configuração da Catraca</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <style>
        body { background-color: #f3f4f6; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; }
    </style>
</head>
<body class="p-8">
    <div class="max-w-3xl mx-auto space-y-6">
        <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
            <h1 class="text-2xl font-bold text-gray-800">Servidor da Catraca</h1>
            <p class="text-gray-500 mt-1">Este computador está aguardando conexões do equipamento físico.</p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                <h2 class="text-lg font-semibold text-gray-800 mb-4">Como conectar a catraca?</h2>
                <p class="text-sm text-gray-600 mb-4">Vá no menu físico da catraca e configure o IP do Servidor para um dos IPs abaixo, usando a porta <b>3001</b>.</p>
                
                <div id="ip-list" class="space-y-2"></div>
                
                <div class="mt-6 p-4 rounded-lg bg-gray-50 flex items-center justify-between">
                    <div>
                        <p class="text-sm font-medium text-gray-800">Status da Conexão</p>
                        <p id="conn-status" class="text-xs text-red-500 font-semibold mt-1">Nenhuma catraca conectada</p>
                        <p id="conn-ip" class="text-xs text-gray-500 mt-1"></p>
                    </div>
                    <div id="conn-indicator" class="w-3 h-3 rounded-full bg-red-500"></div>
                </div>
            </div>

            <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                <h2 class="text-lg font-semibold text-gray-800 mb-4">Cadastrar Facial do Aluno</h2>
                <p class="text-sm text-gray-600 mb-4">Busque um aluno já cadastrado para registrar o rosto dele na catraca. O cadastro do aluno é feito na web, em /app/alunos.</p>
                
                <div class="space-y-4">
                    <div>
                        <label class="block text-xs font-medium text-gray-700 mb-1">Buscar Aluno</label>
                        <input type="text" id="search-name" class="w-full px-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-blue-500 outline-none" placeholder="Digite o nome..." onkeyup="searchAlunos()">
                        <div id="search-results" class="mt-1 bg-white border rounded-md shadow-sm hidden max-h-32 overflow-y-auto"></div>
                    </div>
                    
                    <div id="selected-aluno-container" class="hidden p-3 bg-blue-50 border border-blue-100 rounded-md">
                        <p class="text-xs text-blue-800 font-medium">Aluno Selecionado:</p>
                        <p id="selected-aluno-name" class="text-sm font-bold text-blue-900"></p>
                        <p id="selected-aluno-mat" class="text-xs text-blue-700">Matrícula: <span></span></p>
                        <input type="hidden" id="test-enrollid">
                    </div>

                    <button id="btn-enroll" onclick="testRemoteEnroll()" disabled class="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 px-4 rounded-md text-sm transition-colors">
                        Ativar Câmera da Catraca
                    </button>
                    <div id="enroll-foto" class="hidden mt-3"><img id="enroll-foto-img" class="w-full rounded-md border" alt="Captura da catraca"></div>
                    <p id="enroll-status-msg" class="text-xs text-gray-600 mt-2"></p>
                    
                    <button onclick="testOpenDoor()" class="w-full bg-green-600 hover:bg-green-700 text-white font-medium py-2 px-4 rounded-md text-sm transition-colors mt-2">
                        Abrir Porta (Teste HTTP)
                    </button>
                </div>
            <div class="bg-white p-6 rounded-xl shadow-sm border border-gray-100 md:col-span-2">
                <h2 class="text-lg font-semibold text-gray-800 mb-4">Configuração da Nuvem (Supabase)</h2>
                <p class="text-sm text-gray-600 mb-4">Insira as chaves do seu banco de dados para conectar a catraca.</p>
                
                <form id="config-form" class="space-y-4">
                    <div>
                        <label class="block text-xs font-medium text-gray-700 mb-1">Supabase URL</label>
                        <input type="text" id="supabase-url" class="w-full px-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-blue-500 outline-none" placeholder="https://xyz.supabase.co">
                    </div>
                    <div>
                        <label class="block text-xs font-medium text-gray-700 mb-1">Anon Key (Chave Pública)</label>
                        <input type="password" id="supabase-key" class="w-full px-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-blue-500 outline-none" placeholder="eyJhbGci...">
                    </div>
                    <button type="submit" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2 px-4 rounded-md text-sm transition-colors">
                        Salvar Configurações
                    </button>
                    <p id="save-msg" class="text-xs text-green-600 hidden text-center">Salvo com sucesso! Reinicie o aplicativo.</p>
                </form>
            </div>
        </div>
    </div>

    <script>
        // Fetch IPs
        fetch('/api/sys/ip').then(r=>r.json()).then(d => {
            const list = document.getElementById('ip-list');
            if (d.ips.length === 0) list.innerHTML = '<p class="text-sm text-gray-500">Nenhum IP de rede encontrado.</p>';
            d.ips.forEach(ip => {
                list.innerHTML += \`<div class="bg-blue-50 text-blue-700 px-3 py-2 rounded-md font-mono text-sm font-medium">\${ip}</div>\`;
            });
        });

        // Fetch Config
        fetch('/api/sys/config').then(r=>r.json()).then(d => {
            document.getElementById('supabase-url').value = d.VITE_SUPABASE_URL || '';
            document.getElementById('supabase-key').value = d.VITE_SUPABASE_ANON_KEY || '';
        });

        // Save Config
        document.getElementById('config-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const VITE_SUPABASE_URL = document.getElementById('supabase-url').value;
            const VITE_SUPABASE_ANON_KEY = document.getElementById('supabase-key').value;
            fetch('/api/sys/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY })
            }).then(r=>r.json()).then(d => {
                if (d.success) {
                    const msg = document.getElementById('save-msg');
                    msg.classList.remove('hidden');
                    setTimeout(() => msg.classList.add('hidden'), 3000);
                }
            });
        });

        // Poll Status
        setInterval(() => {
            fetch('/api/catraca/status').then(r=>r.json()).then(d => {
                const status = document.getElementById('conn-status');
                const ipTxt = document.getElementById('conn-ip');
                const indicator = document.getElementById('conn-indicator');
                if (d.connected) {
                    status.textContent = 'Catraca Conectada e Online';
                    status.className = 'text-xs text-green-600 font-semibold mt-1';
                    indicator.className = 'w-3 h-3 rounded-full bg-green-500 animate-pulse';
                    ipTxt.textContent = 'IP: ' + (d.deviceIp || 'Desconhecido');
                } else {
                    status.textContent = 'Nenhuma catraca conectada';
                    status.className = 'text-xs text-red-500 font-semibold mt-1';
                    indicator.className = 'w-3 h-3 rounded-full bg-red-500';
                    ipTxt.textContent = '';
                }
            }).catch(()=>{});
        }, 3000);

        let searchTimeout;
        function searchAlunos() {
            clearTimeout(searchTimeout);
            const query = document.getElementById('search-name').value;
            const resultsDiv = document.getElementById('search-results');
            if (query.length < 2) {
                resultsDiv.classList.add('hidden');
                return;
            }
            searchTimeout = setTimeout(() => {
                fetch('/api/sys/alunos?search=' + encodeURIComponent(query))
                    .then(r=>r.json())
                    .then(data => {
                        resultsDiv.innerHTML = '';
                        if (data.length === 0) {
                            resultsDiv.innerHTML = '<div class="p-2 text-sm text-gray-500">Nenhum aluno encontrado</div>';
                        } else {
                            data.forEach(aluno => {
                                const div = document.createElement('div');
                                div.className = 'p-2 border-b last:border-0 hover:bg-gray-50 cursor-pointer text-sm';
                                div.innerHTML = '<span class="font-medium">' + aluno.nome + '</span> <span class="text-xs text-gray-500 ml-2">Matrícula: ' + (aluno.matricula || 'Sem mat.') + '</span>';
                                div.onclick = () => selectAluno(aluno);
                                resultsDiv.appendChild(div);
                            });
                        }
                        resultsDiv.classList.remove('hidden');
                    });
            }, 300);
        }

        function selectAluno(aluno) {
            if (!aluno.matricula) {
                alert('Esse aluno ainda não tem matrícula (rode o comando SQL para gerar se for antigo)');
                return;
            }
            document.getElementById('search-results').classList.add('hidden');
            document.getElementById('search-name').value = '';
            
            document.getElementById('selected-aluno-container').classList.remove('hidden');
            document.getElementById('selected-aluno-name').textContent = aluno.nome;
            document.getElementById('selected-aluno-mat').querySelector('span').textContent = aluno.matricula;
            document.getElementById('test-enrollid').value = aluno.matricula;
            
            document.getElementById('btn-enroll').disabled = false;
        }

        let enrollTimer = null;
        function testRemoteEnroll() {
            const enrollid = document.getElementById('test-enrollid').value;
            const nome = document.getElementById('selected-aluno-name').textContent;
            if (!enrollid) {
                alert('Selecione um aluno para cadastrar a facial.');
                return;
            }
            const btn = document.getElementById('btn-enroll');
            const statusMsg = document.getElementById('enroll-status-msg');
            btn.disabled = true; btn.textContent = 'Ativando câmera...';
            statusMsg.textContent = 'Posicione o aluno na frente da catraca...';
            fetch('/api/catraca/enroll', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ enrollid, name: nome })
            }).then(function(r) { return r.json(); }).then(function(d) {
                if (!d.success) {
                    alert(d.message || 'A catraca não respondeu.');
                    btn.disabled = false; btn.textContent = 'Ativar Câmera da Catraca';
                    statusMsg.textContent = '';
                    return;
                }
                clearInterval(enrollTimer);
                enrollTimer = setInterval(function() {
                    fetch('/api/catraca/enroll-status').then(function(r) { return r.json(); }).then(function(st) {
                        if (st.msg) statusMsg.textContent = st.msg;
                        if (st.image) {
                            document.getElementById('enroll-foto').classList.remove('hidden');
                            document.getElementById('enroll-foto-img').src = 'data:image/jpeg;base64,' + st.image;
                        }
                        if (st.status === 100) {
                            clearInterval(enrollTimer);
                            statusMsg.textContent = 'Facial cadastrada com sucesso na catraca! Foto salva para o monitor.';
                            btn.disabled = false; btn.textContent = 'Ativar Câmera da Catraca';
                        }
                    }).catch(function() {});
                }, 1500);
            }).catch(function(e) {
                alert('Erro ao enviar comando: ' + e.message);
                btn.disabled = false; btn.textContent = 'Ativar Câmera da Catraca';
                statusMsg.textContent = '';
            });
        }

        function testOpenDoor() {
            fetch('/api/catraca/open', {
                method: 'POST'
            }).then(r=>r.json()).then(d => {
                alert(d.message);
            }).catch(e => {
                alert('Erro: ' + e.message);
            });
        }

    </script>
</body>
</html>
  `;
  res.send(html);
});

let lastSeenAt: number = 0;
let lastProcessedTime: string = ""; // Para evitar logs duplicados

// Start HTTP polling to Catraca
function startCatracaPolling() {
  setInterval(async () => {
    const catracaIp = "10.0.0.4";
    const pwd = "123";
    
    try {
      const response = await fetch(`http://${catracaIp}/api`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Cookie': `pwd=${pwd}; deviceid=1;` 
        },
        body: JSON.stringify({ cmd: 'getrtlog', password: pwd }),
        signal: AbortSignal.timeout(2500)
      });

      if (response.ok) {
        deviceIp = catracaIp;
        lastSeenAt = Date.now();
        
        const data = await response.json();
        
        if (data.result && data.record && Array.isArray(data.record) && data.record.length > 0) {
          for (const record of data.record) {
            // Deduplicação super simples
            if (record.time > lastProcessedTime) {
              console.log(`Novo acesso na catraca: ${record.name} (${record.enrollid}) às ${record.time}`);
              lastProcessedTime = record.time;
              
              // Salva no Supabase em segundo plano (histórico na web) — se
              // falhar, a tela local continua funcionando com o dado local.
              try {
                // Import dinâmico
                const db = await import("./db.js");
                await db.insertCheckin(record.enrollid, record.time);
              } catch (e) {
                console.error("Erro ao salvar checkin:", e);
              }
              // Guarda localmente para o monitor (não depende do Supabase).
              try {
                await addLocalPassage(record);
              } catch (e: any) {
                console.error("Erro ao guardar passagem local:", e.message);
              }
            }
          }
        }
      }
    } catch (e: any) {
      if (e.name !== 'TimeoutError' && e.name !== 'AbortError') {
         console.error("Erro no polling HTTP:", e.message);
      }
    }
  }, 3000);
}

// HTTP API Endpoints for frontend (Vite)
app.get("/api/catraca/status", (req, res) => {
  res.json({
    connected: Date.now() - lastSeenAt < 10000,
    deviceIp: deviceIp,
    // Última vez que a catraca respondeu ao polling (0 = nunca vista
    // desde que o servidor subiu). A tela web usa para o cartão de saúde.
    lastSeenAt: lastSeenAt || null,
  });
});

app.post("/api/catraca/open", async (req, res) => {
  const catracaIp = "10.0.0.4"; // IP Fixo da Catraca para testes
  const pwd = "123";

  try {
    const response = await fetch(`http://${catracaIp}/api`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Cookie': `pwd=${pwd}; deviceid=1;` 
      },
      body: JSON.stringify({ cmd: 'opendoor', doornum: 1, password: pwd })
    });

    const data = await response.json();
    
    if (data.result === true) {
      res.json({ success: true, message: "Comando HTTP enviado e porta aberta!" });
    } else {
      res.status(400).json({ success: false, message: "Catraca respondeu, mas falhou: " + JSON.stringify(data) });
    }
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Erro de rede ao falar com a catraca: " + error.message });
  }
});

app.post("/api/catraca/enroll", async (req, res) => {
  const { enrollid, name } = req.body;
  if (!enrollid) return res.status(400).json({ success: false, message: "Faltando enrollid" });

  const catracaIp = "10.0.0.4"; 
  const pwd = "123";

  try {
    if (name) {
      await fetch(`http://${catracaIp}/api`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
        body: JSON.stringify({ 
          cmd: 'setuserinfo', 
          enrollid, 
          name: name.substring(0, 20),
          admin: 0, card: 0, departmant: "", groupid: 0, pwd: 0, shiftid: 0, verifymode: 0, zoneid: 0,
          password: pwd 
        }),
        signal: AbortSignal.timeout(3000)
      }).catch(console.error); // Ignore errors here, just try to set the name
    }

    // Tentar cancelar qualquer registro em andamento para destravar a catraca ("device is working")
    await fetch(`http://${catracaIp}/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
      body: JSON.stringify({ cmd: 'cancelreg', password: pwd }),
      signal: AbortSignal.timeout(2000)
    }).catch(console.error);

    const response = await fetch(`http://${catracaIp}/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
      body: JSON.stringify({ cmd: 'adduser', flag: 2, enrollid, backupnum: 50, password: pwd }),
      signal: AbortSignal.timeout(3000)
    });
    const data = await response.json();
    console.log("[ENROLL RESPONSE]", data);
    if (data.result !== false) {
      // A captura acontece agora na catraca; o servidor vigia e salva a foto.
      startEnrollFotoWatcher(String(enrollid));
      res.json({ success: true, message: "Câmera ativada com sucesso!" });
    } else {
      res.status(400).json({ success: false, message: "Catraca falhou: " + JSON.stringify(data) });
    }
  } catch (error: any) {
    console.error("[ENROLL ERROR]", error.message);
    res.status(500).json({ success: false, message: "Erro de rede: " + error.message });
  }
});

// Logo da academia (public/favicon.ico — Thor BJJ CF, preto/vermelho/branco).
app.get("/logo", (req, res) => {
  const candidates = [
    path.join(process.cwd(), "public", "favicon.ico"),
    (process as any).resourcesPath ? path.join((process as any).resourcesPath, "public", "favicon.ico") : "",
    (process as any).resourcesPath ? path.join((process as any).resourcesPath, "app.asar", "public", "favicon.ico") : "",
  ].filter(Boolean) as string[];
  for (const f of candidates) {
    if (fs.existsSync(f)) {
      res.setHeader("Content-Type", "image/x-icon");
      return res.sendFile(path.resolve(f));
    }
  }
  res.status(404).send("Logo não encontrada");
});

// Serve a foto do aluno salva no servidor (para o monitor).
app.get("/api/aluno-foto/:matricula", (req, res) => {
  const f = fotoPath(req.params.matricula);
  if (!fs.existsSync(f)) return res.status(404).json({ error: "Sem foto salva para essa matrícula." });
  res.setHeader("Content-Type", "image/jpeg");
  res.sendFile(f);
});

app.get("/api/catraca/enroll-status", async (req, res) => {
  const catracaIp = "10.0.0.4";
  const pwd = "123";

  try {
    const response = await fetch(`http://${catracaIp}/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
      body: JSON.stringify({ cmd: 'checkregstatus', password: pwd }),
      signal: AbortSignal.timeout(2000)
    });
    const data = await response.json();
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/catraca/sync", async (req, res) => {
  const catracaIp = "10.0.0.4";
  const pwd = "123";

  try {
    const db = await import("./db.js");
    const { data: alunos, error: errAlunos } = await db.getSupabase()!
      .from("alunos")
      .select("id, nome, cpf, matricula");
      
    if (errAlunos) throw errAlunos;
    
    const { data: transacoes, error: errTrans } = await db.getSupabase()!
      .from("transacoes")
      .select("id_aluno, status, data_vencimento, tipo");
      
    if (errTrans) throw errTrans;

    if (!alunos) return res.json({ success: true, message: "Nenhum aluno encontrado." });

    let synced = 0;
    let failed = 0;

    const today = new Date().toISOString().slice(0, 10);

    for (const aluno of alunos) {
      const enrollid = aluno.matricula;
      if (!enrollid) continue;

      try {
        const ts = (transacoes ?? []).filter((t: any) => t.id_aluno === aluno.id && t.tipo === "receita");
        const atrasado = ts.some((t: any) => t.status === "pendente" && t.data_vencimento < today);
        const isActive = !atrasado;
        
        if (isActive) {
          // Atualiza dados na catraca
          await fetch(`http://${catracaIp}/api`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
            body: JSON.stringify({ 
              cmd: 'setuserinfo', 
              enrollid, 
              name: aluno.nome.substring(0, 20),
              admin: 0, card: 0, departmant: "", groupid: 0, pwd: 0, shiftid: 0, verifymode: 0, zoneid: 0,
              password: pwd
            }),
            signal: AbortSignal.timeout(2500)
          });
        } else {
          // Remove acesso (status inativo)
          await fetch(`http://${catracaIp}/api`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
            body: JSON.stringify({ 
              cmd: 'deleteusers', 
              list: [enrollid],
              password: pwd
            }),
            signal: AbortSignal.timeout(2500)
          });
        }
        synced++;
      } catch (err) {
        failed++;
        console.error(`Erro ao sincronizar aluno ${aluno.id}:`, err);
      }
    }

    res.json({ success: true, message: `Sincronização concluída: ${synced} sincronizados, ${failed} falhas.` });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Erro ao sincronizar: " + error.message });
  }
});

app.get("/api/sys/debug-alunos", async (req, res) => {
  try {
    const db = await import("./db.js");
    const { data, error } = await db.getSupabase()!.from("alunos").select("id, nome, cpf, matricula");
    res.json({ data, error });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Monitor ao vivo (usado pela tela localhost:3001/monitor)
// LOCAL-FIRST: a tela lê as passagens guardadas no próprio servidor
// (memória + monitor-hoje.json), vindas direto da catraca no polling.
// O Supabase é consultado só como fallback (se o local estiver vazio,
// traz o histórico) e para o "Em dia / Em atraso" do último — tudo em
// melhor esforço, nunca travando a tela.
app.get("/api/monitor/feed", async (req, res) => {
  try {
    const hoje = new Date().toISOString().slice(0, 10);
    let lista: any[] = localPassages.filter((c: any) => String(c.data_hora).slice(0, 10) === hoje);
    let fonte = "local";
    let supabaseStatus = "ok";
    if (lista.length === 0) {
      try {
        const db = await import("./db.js");
        const client = db.getSupabase();
        if (client) {
          const { data, error } = await client
            .from("checkins")
            .select("id, data_hora, origem, observacao, id_aluno, alunos(nome, faixa, matricula)")
            .order("data_hora", { ascending: false })
            .limit(50);
          if (error) throw error;
          lista = data || [];
          if (lista.length) fonte = "supabase";
        } else {
          supabaseStatus = "sem-login";
        }
      } catch (e: any) {
        supabaseStatus = e.message || "erro";
        console.error("[MONITOR FEED] fallback Supabase falhou (tela continua local):", e.message);
      }
    }
    lista = lista.map((c: any) => ({ ...c, fotoUrl: fotoUrlFor(c.alunos?.matricula || c.matricula) || c.fotoUrl || null }));
    const hojeLista = lista.filter((c: any) => String(c.data_hora).slice(0, 10) === hoje);
    const dentroAgora = new Set(hojeLista.map((c: any) => c.id_aluno || c.alunos?.matricula)).size;
    const ultimo = lista[0] || null;
    let ultimoEmAtraso = false;
    if (ultimo?.id_aluno) {
      try {
        const db = await import("./db.js");
        const client = db.getSupabase();
        if (client) {
          const { data: pend } = await client
            .from("transacoes")
            .select("id")
            .eq("id_aluno", ultimo.id_aluno)
            .eq("tipo", "receita")
            .eq("status", "pendente")
            .lt("data_vencimento", hoje)
            .limit(1);
          ultimoEmAtraso = (pend || []).length > 0;
        }
      } catch {}
    }
    res.json({ ok: true, fonte, supabaseStatus, checkins: lista, entradasHoje: hojeLista.length, dentroAgora, ultimo, ultimoEmAtraso });
  } catch (e: any) {
    console.error("[MONITOR FEED]", e.message);
    res.status(500).json({ ok: false, error: e.message, checkins: [], entradasHoje: 0, dentroAgora: 0, ultimo: null, ultimoEmAtraso: false });
  }
});

// Tela de monitoramento ao vivo do servidor local: http://localhost:3001/monitor
// Pode ficar aberta em tela cheia na TV / portaria do PC do servidor.
app.get("/monitor", (req, res) => {
  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Thor BJJ CF - Monitor da Catraca</title>
    <link rel="icon" href="/logo">
    <script src="https://cdn.tailwindcss.com"></script>
    <style>body { background-color: #f3f4f6; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; }</style>
</head>
<body class="p-4 md:p-8">
    <div class="max-w-6xl mx-auto space-y-6">
        <div class="flex flex-wrap items-center justify-between gap-3 bg-black text-white rounded-xl px-5 py-4 border-b-4 border-red-600">
            <div class="flex items-center gap-4">
                <img src="/logo" alt="Thor BJJ CF" class="h-14 w-14 rounded-full bg-white object-cover shrink-0">
                <div>
                    <h1 class="text-2xl font-black tracking-wide">THOR <span class="text-red-500">BJJ</span> CF</h1>
                    <p class="text-gray-300 text-sm">Monitoramento ao Vivo · Quem entrou, quando entrou e se está em dia.</p>
                </div>
            </div>
            <div class="flex gap-2">
                <button onclick="toggleFull()" class="bg-white text-black px-4 py-2 rounded-md text-sm font-medium">Tela cheia (TV / portaria)</button>
                <button onclick="liberar()" class="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-md text-sm font-medium">Liberar Acesso Manual</button>
                <button onclick="abrirModalFacial()" class="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-md text-sm font-medium">Cadastrar Facial</button>
            </div>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div class="bg-white p-4 rounded-xl border"><p class="text-xs uppercase text-gray-500">Catraca</p><p id="k-status" class="text-2xl font-bold mt-1">—</p><p class="text-xs text-gray-500">IP 10.0.0.4 · porta 3001</p></div>
            <div class="bg-white p-4 rounded-xl border"><p class="text-xs uppercase text-gray-500">Entradas hoje</p><p id="k-hoje" class="text-2xl font-bold mt-1">0</p><p class="text-xs text-gray-500">passagens registradas hoje</p></div>
            <div class="bg-white p-4 rounded-xl border"><p class="text-xs uppercase text-gray-500">Dentro agora</p><p id="k-dentro" class="text-2xl font-bold mt-1">0</p><p class="text-xs text-gray-500">alunos distintos que entraram hoje</p></div>
            <div class="bg-white p-4 rounded-xl border"><p class="text-xs uppercase text-gray-500">Última entrada</p><p id="k-ultima" class="text-2xl font-bold mt-1">--:--</p><p id="k-ultima-nome" class="text-xs text-gray-500 truncate">Nenhum acesso ainda</p></div>
        </div>

        <div class="grid gap-6 lg:grid-cols-5">
            <div class="lg:col-span-2 bg-white p-6 rounded-xl border">
                <h2 class="text-lg font-semibold text-gray-800">Último que entrou</h2>
                <p class="text-sm text-gray-500 mb-4">Confirme o rosto com o nome na tela do computador.</p>
                <div id="ultimo"></div>
            </div>
            <div class="lg:col-span-3 bg-white rounded-xl border overflow-hidden">
                <div class="p-4 border-b flex flex-wrap items-center justify-between gap-3">
                    <h2 class="text-lg font-semibold text-gray-800">Feed de Passagens</h2>
                    <input id="busca" onkeyup="render()" placeholder="Buscar por nome..." class="border rounded-md px-3 py-2 text-sm w-full sm:w-64">
                </div>
                <div id="feed" class="divide-y max-h-[480px] overflow-y-auto"></div>
            </div>
        </div>
        <p class="text-xs text-gray-400 text-center">Thor BJJ CF · Cabo Frio - RJ · Brazilian Jiu-Jitsu · Desde 2009 · Dados direto da catraca (local)</p>
    </div>

    <!-- Modal Cadastrar Facial (v11): sem sair do monitor -->
    <div id="modal-facial" class="hidden fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50" onclick="if (event.target === this) fecharModalFacial()">
        <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div class="flex items-center justify-between">
                <h2 class="text-lg font-semibold text-gray-800">Cadastrar Facial do Aluno</h2>
                <button onclick="fecharModalFacial()" class="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
            </div>
            <p class="text-sm text-gray-500">Busque um aluno já cadastrado para registrar o rosto dele na catraca, sem sair do monitor.</p>
            <div>
                <label class="block text-xs font-medium text-gray-700 mb-1">Buscar aluno</label>
                <input type="text" id="modal-busca" onkeyup="buscarAlunoModal()" placeholder="Digite o nome..." class="w-full px-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-red-500 outline-none">
                <div id="modal-resultados" class="mt-1 bg-white border rounded-md shadow-sm hidden max-h-40 overflow-y-auto"></div>
            </div>
            <div id="modal-selecionado" class="hidden p-3 bg-blue-50 border border-blue-100 rounded-md">
                <p class="text-xs text-blue-800 font-medium">Aluno selecionado:</p>
                <p id="modal-nome" class="text-sm font-bold text-blue-900"></p>
                <p class="text-xs text-blue-700">Matrícula: <span id="modal-mat"></span></p>
                <input type="hidden" id="modal-enrollid">
            </div>
            <div id="modal-foto" class="hidden"><img id="modal-foto-img" class="w-full rounded-md border" alt="Captura da catraca"></div>
            <p id="modal-status" class="text-xs text-gray-600"></p>
            <div class="flex gap-2">
                <button id="modal-btn-ativar" onclick="ativarCameraModal()" disabled class="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium py-2 px-4 rounded-md text-sm">Ativar câmera da catraca</button>
                <button onclick="fecharModalFacial()" class="bg-white border px-4 py-2 rounded-md text-sm font-medium">Fechar</button>
            </div>
        </div>
    </div>

    <script>
        var dados = null;
        function hora(s) { try { return new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (e) { return s; } }
        function nome(c) { return (c.alunos && c.alunos.nome) ? c.alunos.nome : 'Aluno Desconhecido'; }
        function toggleFull() { if (!document.fullscreenElement) { document.documentElement.requestFullscreen(); } else { document.exitFullscreen(); } }
        function liberar() {
            fetch('/api/catraca/open', { method: 'POST' }).then(function(r) { return r.json(); }).then(function(d) { alert(d.message || 'Comando enviado'); }).catch(function() { alert('Erro ao comunicar com a catraca.'); });
        }
        function carregar() {
            fetch('/api/monitor/feed').then(function(r) { return r.json(); }).then(function(d) { dados = d; render(); }).catch(function() {});
            fetch('/api/catraca/status').then(function(r) { return r.json(); }).then(function(d) {
                document.getElementById('k-status').textContent = d.connected ? 'Online' : 'Offline';
            }).catch(function() {});
        }
        function render() {
            if (!dados) return;
            if (dados.ok === false) {
                document.getElementById('feed').innerHTML = '<p class="text-sm text-red-600 text-center py-8">Não consegui ler os acessos: ' + (dados.error || 'Supabase não inicializado') + '. Faça login primeiro em <a class="underline" href="/login">/login</a> e recarregue o monitor.</p>';
                document.getElementById('ultimo').innerHTML = '<p class="text-sm text-red-600 text-center py-8">Supabase sem acesso — faça login em /login primeiro.</p>';
                return;
            }
            document.getElementById('k-hoje').textContent = dados.entradasHoje || 0;
            document.getElementById('k-dentro').textContent = dados.dentroAgora || 0;
            var u = dados.ultimo;
            var ultDiv = document.getElementById('ultimo');
            if (!u) {
                document.getElementById('k-ultima').textContent = '--:--';
                document.getElementById('k-ultima-nome').textContent = 'Nenhum acesso ainda';
                ultDiv.innerHTML = '<p class="text-sm text-gray-500 text-center py-8">Nenhum acesso registrado ainda.</p>';
            } else {
                document.getElementById('k-ultima').textContent = hora(u.data_hora).slice(0, 5);
                document.getElementById('k-ultima-nome').textContent = nome(u);
                var avatarU = u.fotoUrl ? '<img src="' + u.fotoUrl + '" class="h-20 w-20 shrink-0 rounded-full object-cover border" alt="">' : '<div class="h-20 w-20 shrink-0 bg-red-100 rounded-full flex items-center justify-center text-red-700 font-bold text-3xl">' + (nome(u)[0] || '?') + '</div>';
                var faixa = (u.alunos && u.alunos.faixa) ? u.alunos.faixa : '—';
                var mat = (u.alunos && u.alunos.matricula) ? ' · Matrícula ' + u.alunos.matricula : '';
                var badge = dados.ultimoEmAtraso
                    ? '<span class="px-3 py-1 bg-red-100 text-red-700 rounded-full text-sm font-medium">Em atraso</span>'
                    : '<span class="px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-medium">Em dia</span>';
                ultDiv.innerHTML = '<div class="flex items-center gap-4">' + avatarU + '<div class="min-w-0"><p class="text-2xl font-bold leading-tight">' + nome(u) + '</p><p class="text-sm text-gray-500">Faixa ' + faixa + mat + '</p><p class="text-lg font-mono font-semibold mt-1">' + hora(u.data_hora) + '</p></div></div><div class="flex flex-wrap gap-2 mt-4"><span class="px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-medium">Liberado</span>' + badge + '</div>';
            }
            var q = (document.getElementById('busca').value || '').trim().toLowerCase();
            var lista = (dados.checkins || []).filter(function(c) { return !q || nome(c).toLowerCase().indexOf(q) !== -1; });
            var feed = document.getElementById('feed');
            if (lista.length === 0) { feed.innerHTML = '<p class="text-sm text-gray-500 text-center py-8">Nenhum acesso encontrado.</p>'; return; }
            var html = '';
            lista.forEach(function(c) {
                var f = (c.alunos && c.alunos.faixa) ? 'Faixa ' + c.alunos.faixa : 'Catraca Local';
                var avatarC = c.fotoUrl ? '<img src="' + c.fotoUrl + '" class="h-10 w-10 shrink-0 rounded-full object-cover border" alt="">' : '<div class="h-10 w-10 shrink-0 bg-red-100 rounded-full flex items-center justify-center text-red-700 font-bold">' + (nome(c)[0] || '?') + '</div>';
                html += '<div class="flex items-center justify-between p-4 gap-3"><div class="flex items-center gap-4 min-w-0">' + avatarC + '<div class="min-w-0"><p class="font-semibold text-gray-900">' + nome(c) + '</p><p class="text-xs text-gray-500">Liberado · ' + f + '</p></div></div><div class="text-sm text-gray-500 font-mono shrink-0">' + hora(c.data_hora) + '</div></div>';
            });
            feed.innerHTML = html;
        }
        // ---- Modal Cadastrar Facial (v11) ----
        var alunoModal = null;
        var timerModal = null;
        function abrirModalFacial() {
            document.getElementById('modal-facial').classList.remove('hidden');
            document.getElementById('modal-busca').focus();
        }
        function fecharModalFacial() {
            clearInterval(timerModal);
            document.getElementById('modal-facial').classList.add('hidden');
            var btn = document.getElementById('modal-btn-ativar');
            btn.disabled = true; btn.textContent = 'Ativar câmera da catraca';
        }
        var timerBuscaModal;
        function buscarAlunoModal() {
            clearTimeout(timerBuscaModal);
            var q = document.getElementById('modal-busca').value;
            var div = document.getElementById('modal-resultados');
            if (q.length < 2) { div.classList.add('hidden'); return; }
            timerBuscaModal = setTimeout(function() {
                fetch('/api/sys/alunos?search=' + encodeURIComponent(q)).then(function(r) { return r.json(); }).then(function(data) {
                    div.innerHTML = '';
                    if (!data || data.length === 0) {
                        div.innerHTML = '<div class="p-2 text-sm text-gray-500">Nenhum aluno encontrado</div>';
                    } else {
                        data.forEach(function(a) {
                            var item = document.createElement('div');
                            item.className = 'p-2 border-b last:border-0 hover:bg-gray-50 cursor-pointer text-sm';
                            item.innerHTML = '<span class="font-medium">' + a.nome + '</span> <span class="text-xs text-gray-500 ml-2">Matrícula: ' + (a.matricula || 'Sem mat.') + '</span>';
                            item.onclick = function() { selecionarAlunoModal(a); };
                            div.appendChild(item);
                        });
                    }
                    div.classList.remove('hidden');
                }).catch(function() {});
            }, 300);
        }
        function selecionarAlunoModal(a) {
            if (!a.matricula) { alert('Esse aluno ainda não tem matrícula.'); return; }
            alunoModal = a;
            document.getElementById('modal-resultados').classList.add('hidden');
            document.getElementById('modal-busca').value = '';
            document.getElementById('modal-selecionado').classList.remove('hidden');
            document.getElementById('modal-nome').textContent = a.nome;
            document.getElementById('modal-mat').textContent = a.matricula;
            document.getElementById('modal-enrollid').value = a.matricula;
            document.getElementById('modal-btn-ativar').disabled = false;
            document.getElementById('modal-status').textContent = '';
        }
        function ativarCameraModal() {
            if (!alunoModal) return;
            var btn = document.getElementById('modal-btn-ativar');
            var statusEl = document.getElementById('modal-status');
            btn.disabled = true; btn.textContent = 'Ativando câmera...';
            statusEl.textContent = 'Posicione o aluno na frente da catraca...';
            fetch('/api/catraca/enroll', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enrollid: alunoModal.matricula, name: alunoModal.nome })
            }).then(function(r) { return r.json(); }).then(function(d) {
                if (!d.success) {
                    alert(d.message || 'A catraca não respondeu.');
                    btn.disabled = false; btn.textContent = 'Ativar câmera da catraca';
                    statusEl.textContent = '';
                    return;
                }
                clearInterval(timerModal);
                timerModal = setInterval(function() {
                    fetch('/api/catraca/enroll-status').then(function(r) { return r.json(); }).then(function(st) {
                        if (st.msg) statusEl.textContent = st.msg;
                        if (st.image) {
                            document.getElementById('modal-foto').classList.remove('hidden');
                            document.getElementById('modal-foto-img').src = 'data:image/jpeg;base64,' + st.image;
                        }
                        if (st.status === 100) {
                            clearInterval(timerModal);
                            statusEl.textContent = 'Facial cadastrada com sucesso na catraca! Foto salva para o monitor.';
                            btn.disabled = false; btn.textContent = 'Ativar câmera da catraca';
                        }
                    }).catch(function() {});
                }, 1500);
            }).catch(function() {
                alert('Erro de conexão com o servidor local.');
                btn.disabled = false; btn.textContent = 'Ativar câmera da catraca';
                statusEl.textContent = '';
            });
        }
        document.addEventListener('keydown', function(e) { if (e.key === 'Escape') fecharModalFacial(); });

        carregar();
        setInterval(carregar, 3000);
    </script>
</body>
</html>`;
  res.send(html);
});

// Sync Loop com Supabase
function startSyncLoop() {
  setInterval(async () => {
    try {
      const db = await import("./db.js");
      const { data: alunos, error } = await db.getSupabase()!
        .from("alunos")
        .select("id, nome, cpf, matricula");
        
      if (error) throw error;
      if (!alunos || !deviceIp) return;

      const catracaIp = "10.0.0.4";
      const pwd = "123";

      for (const aluno of alunos) {
        // Temporariamente desativando a exclusão até confirmarmos a regra de negócio
        // e o campo correto de matrícula/status.
        const enrollid = aluno.matricula;
        if (!enrollid) continue;

        if (true) { // Ativo (placeholder)
          // Adiciona ou atualiza na catraca
          await fetch(`http://${catracaIp}/api`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Cookie': `pwd=${pwd}; deviceid=1;` },
            body: JSON.stringify({ 
              cmd: 'setuserinfo', 
              enrollid: enrollid, 
              name: aluno.nome.substring(0, 20), // Truncate to avoid overflow
              password: pwd
            }),
            signal: AbortSignal.timeout(2500)
          }).catch(()=>{});
        }
      }
    } catch (e: any) {
      console.error("Erro no sync loop:", e.message);
    }
  }, 60000); // Roda a cada 1 minuto
}

export function startCatracaServer() {
  startCatracaPolling();
  startSyncLoop();



  server.listen(PORT, '0.0.0.0', async () => {
    console.log(`Catraca Server (HTTP + WS) running on port ${PORT}`);
    console.log(`Configuration UI available at: http://localhost:${PORT}/config`);
    
    // Auto-open browser in standalone mode (only if not running inside Electron)
    if (!process.versions.electron) {
      try {
        await open(`http://localhost:${PORT}/config`);
      } catch (e) {
        console.log("Could not open browser automatically.");
      }
    }
  }).on('error', (e: any) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`\n=========================================\nERRO FATAL: A porta ${PORT} já está em uso.\n=========================================`);
      console.error("Isso geralmente acontece porque já existe outra versão do CatracaBJJ.exe rodando.");
      console.error("Por favor, feche a versão anterior (pelo Gerenciador de Tarefas se necessário) e tente abrir novamente.\n");
      // Mantenha o processo vivo por alguns segundos para o usuário conseguir ler a mensagem
      setTimeout(() => process.exit(1), 10000);
    } else {
      console.error("Erro no servidor:", e);
    }
  });

  return { server, wss };
}

// Inicia o servidor sempre que este arquivo for executado
startCatracaServer();
