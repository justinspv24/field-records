# Field records: fertilizer records for a farm

A dashboard that turns a farmer's quick entries into legally correct fertilizer records
(German Fertilizer Ordinance, Bavaria): it blocks entries in closed periods or over the
organic N limit, shows which days are allowed, plans applications, and exports the official
field card. It installs as an app and works without signal in the field.
React + TypeScript; the legal rules are in `src/domain/rules.ts`.

## Run it on your laptop

You need Node.js 22.18 or newer (`node --version`).

```
npm install           # once: installs the packages
npm run dev           # then open http://localhost:5173
npm run check         # must say: RESULT: all checks passed
```

How the map and the voice input plug in: see `INTEGRATION.md`.

## Online (Vercel)

Live at **https://field-records-mu.vercel.app**: the Vercel project `field-records`.
`vercel.json` holds the build settings, so there is nothing to set in Vercel.

To put a new version online, from this folder:

```
npm run check                          # must say: RESULT: all checks passed
npx vercel@latest deploy --prod --yes  # builds on Vercel and replaces the live version
```

Vercel builds the app, but it does not run the checks, so always run them first. A push to
GitHub does not deploy by itself: Vercel's GitHub app cannot see this private repository yet.
To deploy on every push, give the Vercel GitHub app access to it, then run `npx vercel git connect`.

## Use it as an app

- **On a laptop:** double-click `start-app.bat` (or run `npm run app`). It builds the app and
  opens http://localhost:4173. In Chrome or Edge, click **Install app** under the farm's name.
- **On a phone:** a phone only installs an app from an `https://` address, so use the Vercel
  link. On Android, tap **Install app**. On an iPhone, tap Share, then **Add to Home Screen**.

How it works:

- `public/manifest.webmanifest` gives the name, colours, icons, and shortcuts to the four tabs.
- `src/sw.js` is the service worker. On the first visit it downloads every file of the app,
  so later starts need no network. `npm run build` fills in the list of files
  (`sw-build.js`), so every build is a new version. When one arrives, the app shows
  "A new version of the app is ready" and waits for **Reload**, so nothing half-typed is lost.
- `src/pwa.ts` registers the worker and keeps the browser's install prompt for the button.
- The icons are drawn by `npm run icons` (`tools/make-icons.mjs`).

Records are kept in the browser on that one device and are not shared between devices. On an
iPhone the installed app keeps its own records, separate from Safari's.

## The checks

`npm run check` runs them all:

| Check | File | What it proves |
| --- | --- | --- |
| Legal rules | `checks/rule-tests.mjs` | The rules give the answer the law gives, each with its source. |
| Note reader | `checks/parser-tests.mjs` | The assistant takes only what was clearly said and never guesses a field. |
| App install | `checks/app-tests.mjs` | The manifest and icons are valid, so the app stays installable. |
| Slop scan | `checks/slop-scan.mjs` | No filler, leftovers or unfinished markers in what the farmer sees. |
| Self-test | `checks/self-test.mjs` | The slop scan can still fail. |

With Claude Code, `.claude/settings.json` runs the checks after every edit and before Claude
says it is done (`checks/hook.mjs`).
