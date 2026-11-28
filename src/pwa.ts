// Installing the dashboard as an app.
// Two halves: the service worker (src/sw.js) that makes it open without signal,
// and the browser's install prompt, held back so the app can offer a real button
// instead of hoping the farmer finds it in the browser menu.
import { useSyncExternalStore } from "react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface AppShell {
  /** The browser has offered to install the app; promptInstall() shows its dialog. */
  canInstall: boolean;
  /** A new version is downloaded and waits for applyUpdate(). */
  updateReady: boolean;
}

let deferred: InstallPromptEvent | null = null;
let waiting: ServiceWorker | null = null;
let asked = false;
let snapshot: AppShell = { canInstall: false, updateReady: false };
const listeners = new Set<() => void>();

function publish(): void {
  snapshot = { canInstall: deferred !== null, updateReady: waiting !== null };
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const useAppShell = (): AppShell => useSyncExternalStore(subscribe, () => snapshot);

/** True when the dashboard is running as the installed app. */
export function isStandalone(): boolean {
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  // iOS never implemented display-mode, but sets this instead.
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone and iPad have no install prompt: the farmer uses Share, then Add to Home Screen. */
export function isIOS(): boolean {
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS reports itself as a Mac; touch points give it away.
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  // The prompt can be used once; drop it first so a double tap cannot fire it twice.
  deferred = null;
  publish();
  await event.prompt();
  return (await event.userChoice).outcome === "accepted";
}

/** Switch to the waiting version. The page reloads once the new worker has taken over. */
export function applyUpdate(): void {
  asked = true;
  if (waiting) waiting.postMessage("skip-waiting");
  else window.location.reload();
}

export function initPwa(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    publish();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    publish();
  });

  if (!("serviceWorker" in navigator)) return;
  // The dev server hands out unbundled modules; a worker caching those would fight hot reload.
  if (!import.meta.env.PROD) return;

  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // The first install also changes the controller; only reload when the farmer asked.
    if (!asked || reloading) return;
    reloading = true;
    window.location.reload();
  });

  const watch = (worker: ServiceWorker | null): void => {
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        waiting = worker;
        publish();
      }
    });
  };

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) {
          waiting = registration.waiting;
          publish();
        }
        watch(registration.installing);
        registration.addEventListener("updatefound", () => watch(registration.installing));
        // An installed app can stay open for days: look for a new version whenever it comes back.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") registration.update().catch(() => undefined);
        });
      })
      .catch(() => {
        // No offline support this time; the dashboard still works online.
      });
  });
}
