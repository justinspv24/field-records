import type { Plugin } from "vite";

/** Writes dist/sw.js from src/sw.js with this build's version and file list. */
export function serviceWorker(): Plugin;
