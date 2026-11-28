# Field records: fertilizer records for a farm

A dashboard that turns a farmer's quick entries into legally correct fertilizer records
(German Fertilizer Ordinance, Bavaria): it blocks entries in closed periods or over the
organic N limit, shows which days are allowed, plans applications, and exports the official
field card. It installs as an app and works without signal in the field.
React + TypeScript; the legal rules are in `src/domain/rules.ts`.

The assistant (bottom right) takes typed or spoken notes and photos of bills, delivery notes
or handwritten records. Claude reads them into a draft; the rules check it; the farmer
confirms before anything is saved. See "Reading with Claude" below.

## Run it on your laptop

You need Node.js 22.18 or newer (`node --version`).

```
npm install           # once: installs the packages
npm run dev           # then open http://localhost:5173
npm run check         # must say: RESULT: all checks passed
```

How the map and the voice input plug in: see `INTEGRATION.md`.

## Online (Vercel)

Live at **https://field-records-mu.vercel.app**: the Vercel project `field-records`, connected
to this GitHub repository. `vercel.json` holds the build settings, so there is nothing to set in Vercel.

Every push to `main` builds the app and replaces the live version. A push to any other branch
gets its own preview link instead. Vercel builds the app and the server function in `api/`, but
it does not run the checks, so run them before you push:

```
npm run check   # must say: RESULT: all checks passed
git push
```

To put the folder online without pushing: `npx vercel@latest deploy --prod --yes`.

## Reading with Claude

`api/read.ts` is the only server part. The browser sends it the note (with the farmer's
earlier messages about the same record) or the photo, shrunk to 2000 px, plus the farm's field
and fertilizer names. It asks Claude (`claude-opus-5-5`, structured output) and returns the
answer. `src/assistant/claude-reader.ts` then keeps only what fits the farm: a field and a
fertilizer from its own lists, a positive amount, a real date. Amounts are converted by our
own code. A bill's date is never taken as the day it was spread; the assistant asks for the
field and the day. Nothing is saved until the rules pass and the farmer says yes.

**The API key.** Claude needs an Anthropic API key (it starts with `sk-ant-api03-`; make one
at console.anthropic.com). It lives only on the server, never in `src/` or the repository:

- **Online:** Vercel > the `field-records` project > Settings > Environment Variables:
  name `ANTHROPIC_API_KEY`, environment Production. Or, from this folder:
  `npx vercel env add ANTHROPIC_API_KEY production` (it asks for the value). A new key is
  used from the next deployment on: the next push to `main`, or Redeploy in Vercel.
- **On a laptop:** put the line `ANTHROPIC_API_KEY=...` in a file `.env.local` in this folder
  (it is in `.gitignore`), then `npm run dev` or `npm run app`. Restart after changing it.

Without a key, or without signal, notes are read by the built-in rule parser
(`src/assistant/parser.ts`) and photos get a message asking the farmer to type or say what is
on them. The assistant shows which reader is in use.

What goes to Anthropic: the notes, the photos, and the field and fertilizer names. Every
request costs a little; set a monthly spend limit in the Anthropic console. The endpoint only
answers the dashboard's own pages, but anyone who opens the app can use it, so a Vercel
firewall rate limit on `/api/read` is a good idea once the app is shared.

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
| Voice | `checks/voice-tests.mjs` | Replies read aloud sound right (units, dates), and a note without a day is flagged, so voice mode asks for it. |
| Claude reader | `checks/reader-tests.mjs` | Only answers that fit the farm get through, a bill's date is never the spreading day, and the server keeps its key and serves only the dashboard. Never calls Claude. |
| App install | `checks/app-tests.mjs` | The manifest and icons are valid, so the app stays installable. |
| Slop scan | `checks/slop-scan.mjs` | No filler, leftovers or unfinished markers in what the farmer sees. |
| Self-test | `checks/self-test.mjs` | The slop scan can still fail. |

With Claude Code, `.claude/settings.json` runs the checks after every edit and before Claude
says it is done (`checks/hook.mjs`).
