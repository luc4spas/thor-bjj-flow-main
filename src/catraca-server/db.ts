import { createClient } from "@supabase/supabase-js";
import { Database } from "../integrations/supabase/types";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { WebSocket as WSWebSocket } from "ws";

dotenv.config();

// Lê a configuração no momento da chamada (não no carregamento do módulo).
// Antes, o db.ts lia o config.json na importação, antes do electron-main
// definir APP_CONFIG_PATH e copiar o config.json — por isso, no app
// empacotado, o Supabase ficava nulo mesmo com o config.json no projeto,
// e a configuração salva via /config sumia a cada rebuild (era salva em
// win-unpacked/config.json, pasta substituída pelo build novo).
function loadConfig(): { url: string; key: string } {
  let url = process.env.VITE_SUPABASE_URL || "";
  let key = process.env.VITE_SUPABASE_ANON_KEY || "";

  // Sem __dirname aqui: ele não existe em ES module (tsx / Node ESM) e
  // quebrava o `npx tsx src/catraca-server/index.ts` com
  // "ReferenceError: __dirname is not defined in ES module scope".
  // APP_CONFIG_PATH (userData, no app empacotado) + cwd (raiz do projeto,
  // no dev) + resourcesPath já cobrem os dois casos.
  const candidates = [
    process.env.APP_CONFIG_PATH,
    path.join(process.cwd(), "config.json"),
    (process as any).resourcesPath ? path.join((process as any).resourcesPath, "config.json") : "",
    (process as any).resourcesPath ? path.join((process as any).resourcesPath, "app.asar", "config.json") : "",
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const localConfig = JSON.parse(fs.readFileSync(p, "utf8"));
      if (localConfig.VITE_SUPABASE_URL) url = localConfig.VITE_SUPABASE_URL;
      if (localConfig.VITE_SUPABASE_ANON_KEY) key = localConfig.VITE_SUPABASE_ANON_KEY;
      if (url && key) break;
    } catch (e) {
      // ignora arquivo inválido e tenta o próximo
    }
  }
  return { url, key };
}

let supabaseClient: any = null;

export function getSupabase(): any | null {
  if (supabaseClient) return supabaseClient;
  const { url, key } = loadConfig();
  if (!url || !key) {
    console.warn("Faltando variáveis do Supabase. Configure via interface web ou .env");
    return null;
  }
  try {
    new URL(url);
    if (!globalThis.WebSocket) {
      globalThis.WebSocket = WSWebSocket as any;
    }
    supabaseClient = createClient<Database>(url, key, {
      auth: {
        persistSession: false
      }
    });
  } catch (err: any) {
    console.error("Erro ao inicializar Supabase. Verifique a URL e a Anon Key no config.json:", err.message);
    return null;
  }
  return supabaseClient;
}

// Compatibilidade: avaliado no carregamento, pode ser null no app empacotado.
// O código novo deve usar getSupabase(), que lê o config na hora da chamada.
export const supabase = getSupabase();

export async function loginSupabase(email: string, password: string) {
  const client = getSupabase();
  if (!client) throw new Error("Supabase não inicializado. Verifique a URL e a Chave Pública (Anon Key).");
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function insertCheckin(enrollid: number, time: string) {
  const client = getSupabase();
  if (!client) {
    console.log(`[DRY RUN] Received checkin for enrollid: ${enrollid} at ${time}. Supabase client not initialized.`);
    return;
  }

  console.log(`Received checkin for enrollid: ${enrollid} at ${time}`);

  // Fetch the aluno id using matricula (which maps to enrollid)
  const { data: aluno, error: err } = await client
    .from('alunos')
    .select('id')
    .eq('matricula', String(enrollid)) // the column might be string or int, so we can cast to string if needed, wait Supabase will convert automatically. Let's pass enrollid as is
    .limit(1)
    .maybeSingle();

  if (err || !aluno) {
    console.error(`Aluno with matricula ${enrollid} not found:`, err?.message);
    return;
  }

  const { error } = await client
    .from("checkins")
    .insert({
      id_aluno: aluno.id,
      data_hora: time,
      origem: "catraca",
      observacao: "Acesso via catraca"
    });
    
  if (error) {
    console.error("Error inserting checkin:", error);
  } else {
    console.log("Checkin inserted successfully for", aluno.id);
  }
}
