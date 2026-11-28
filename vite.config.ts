import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";
import { serviceWorker } from "./sw-build.js";

type Api = { default: { fetch(request: Request): Promise<Response> } };

/**
 * Serves api/read.ts on the laptop too (npm run dev, npm run app), the way Vercel serves it
 * online, so photos and notes are read by Claude there as well. Restart after editing it.
 */
function localApi(): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith("/api/")) return next();
    try {
      if (!req.url.startsWith("/api/read")) {
        res.statusCode = 404;
        res.end();
        return;
      }
      const api = (await import(new URL("./api/read.ts", import.meta.url).href)) as Api;
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const response = await api.default.fetch(
        new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
          method: req.method,
          headers,
          body: hasBody ? new Uint8Array(Buffer.concat(chunks)) : undefined,
        }),
      );
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "failed", message: String(error) }));
    }
  };
  return {
    name: "local-api",
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

export default defineConfig(({ mode }) => {
  // On a laptop the Claude API key can live in .env.local, which is never committed.
  // Only variables starting with VITE_ ever reach the browser; this one does not.
  const env = loadEnv(mode, process.cwd(), "");
  if (!process.env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;

  return {
    // Relative paths, so the built app works wherever it is hosted, in a sub-folder too.
    base: "./",
    plugins: [react(), serviceWorker(), localApi()],
    server: { port: 5173, open: false },
    preview: { port: 4173 },
  };
});
