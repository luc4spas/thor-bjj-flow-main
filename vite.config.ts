// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
// @cloudflare/vite-plugin builds from this — wrangler.jsonc main alone is insufficient.
export default defineConfig({
  nitro: {
    // Deploy atual: Cloudflare Workers. Preset fixo para o build nao
    // depender de variavel de ambiente no painel (foi o que quebrou
    // os dois ultimos deploys). Para voltar a Netlify/Vercel, trocar
    // para "netlify" ou "vercel" aqui.
    preset: "cloudflare-module",
  },
  tanstackStart: {
    server: { entry: "server" },
  },
});
