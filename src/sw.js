/**
 * Field records service worker: what lets the dashboard open as an app, with or
 * without signal.
 *
 * This file is a template. `npm run build` copies it to dist/sw.js and replaces
 * __BUILD__ with this build's version and the list of every file it produced
 * (see vite.config.ts). So every build is a new worker, and the files are never
 * listed by hand.
 *
 * - Install: every file of the build is downloaded once, so the app opens and
 *   records can be made in a field with no signal at all. The records themselves
 *   live in the browser's storage, never in this cache.
 * - Opening the app: answered from the cache straight away. A new build waits
 *   until the farmer taps Reload, so a half-typed entry is never thrown away by
 *   an update.
 * - Never cached: anything under /api/, and anything from another server except
 *   the font files, so a stale answer from a server can never be shown as current.
 */

const BUILD = __BUILD__;
const PRECACHE = `fr-app-${BUILD.version}`;
// Fonts keep their content hash in the file name, so they can outlive a build.
const RUNTIME = "fr-runtime";
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

const scope = new URL(self.registration.scope);
const at = (path) => new URL(path, scope).href;
const PRECACHED = new Set(BUILD.files.map(at));
const INDEX = at("index.html");

self.addEventListener("install", (event) => {
  // All or nothing: a half-downloaded app would open offline and then break.
  // If one file fails, this worker is dropped and the next visit tries again.
  event.waitUntil(
    caches.open(PRECACHE).then((cache) => cache.addAll([...PRECACHED].map((url) => new Request(url, { cache: "reload" })))),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith("fr-") && key !== PRECACHE && key !== RUNTIME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

// The page sends this when the farmer taps Reload on "A new version is ready".
self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request, RUNTIME));
    return;
  }
  if (url.origin !== scope.origin || !url.href.startsWith(scope.href)) return;
  if (url.pathname.includes("/api/")) return;

  // Opening the app, from the home screen or a shortcut: the cached page, at once.
  // The tab is in the #hash, which never reaches here.
  if (request.mode === "navigate" && (url.pathname === scope.pathname || url.href.split(/[?#]/)[0] === INDEX)) {
    event.respondWith(caches.match(INDEX, { cacheName: PRECACHE }).then((hit) => hit ?? fetch(request)));
    return;
  }

  const plain = url.href.split("#")[0];
  if (PRECACHED.has(plain)) {
    event.respondWith(caches.match(plain, { cacheName: PRECACHE }).then((hit) => hit ?? fetch(request)));
    return;
  }

  // Font files are left out of the install (the browser only needs a few of them);
  // they are kept the first time they are used.
  if (/\.(woff2?|ttf)$/.test(url.pathname)) event.respondWith(cacheFirst(request, RUNTIME));
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && (response.type === "basic" || response.type === "cors")) void cache.put(request, response.clone());
  return response;
}
