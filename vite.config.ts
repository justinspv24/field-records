import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { serviceWorker } from "./sw-build.js";

export default defineConfig({
  // Relative paths, so the built app works wherever it is hosted, in a sub-folder too.
  base: "./",
  plugins: [react(), serviceWorker()],
  server: { port: 5173, open: false },
  preview: { port: 4173 },
});
