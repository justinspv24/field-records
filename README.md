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
gets its own preview link instead. Vercel runs every check before it builds
(`"buildCommand"` in `vercel.json`): when a check is red, the build fails and the version
that is live stays live. Run the checks yourself before you push, so you see the problem first:

```
npm run check   # must say: RESULT: all checks passed
git push
```

GitHub runs the same checks on every push and pull request (**Actions** tab, **Pipeline**).
That run also compares the legal cases with the version before, which Vercel cannot do
because it builds without the history. To make Vercel wait for it before a version goes
live: Vercel > the project > Settings > Deployment Checks, add **Checks** from **Pipeline**.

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
| Self-test | `checks/self-test.mjs` | The checks can still fail: a checker that allows everything, a moved answer, filler and a key are all caught. |
| Legal rules | `checks/rule-tests.mjs` | The rules give the answer the law gives for every case in `cases/rule-cases.json`, each with its source. |
| Confirmed answers | `checks/goalposts.mjs` | No legal answer changed without a new source, and no case vanished without someone agreeing. |
| Note reader | `checks/parser-tests.mjs` | The assistant takes only what was clearly said and never guesses a field. |
| Claude reader | `checks/reader-tests.mjs` | Only answers that fit the farm get through, a bill's date is never the spreading day, and the server keeps its key and serves only the dashboard. Never calls Claude. |
| Voice | `checks/voice-tests.mjs` | Replies read aloud sound right (units, dates), and a note without a day is flagged, so voice mode asks for it. |
| App install | `checks/app-tests.mjs` | The manifest and icons are valid, so the app stays installable. |
| Slop scan | `checks/slop-scan.mjs` | No filler, leftovers or unfinished markers in what the farmer sees. |
| Secret scan | `checks/secret-scan.mjs` | No API key or other secret in any file that would be saved to the repository. |

Where they run:

- **Claude Code:** `.claude/settings.json` runs them after every edit and before Claude says
  it is done (`checks/hook.mjs`). While a check is red, Claude is sent back to work.
- **Vercel:** before every build. Red means no new version online.
- **GitHub:** `.github/workflows/pipeline.yml` on every push and pull request.
  `.github/workflows/basic-ci.yml` (`tools/basic-ci.mjs`) also checks that JSON is valid,
  no `.env` file or file over 1 MB is saved, and, on a pull request, that the
  `pre-pr-review` skill passed for exactly that code (`REVIEW.md`).

### A new legal rule starts as a case

1. Add a case to `cases/rule-cases.json`: the entry, the answer the law gives in `expect`,
   and the legal source in `source`.
2. Run `npm run check` and watch it fail: the rules do not know it yet.
3. Change `src/domain/rules.ts` until every case passes.

When the law changes an answer, change `expect` and `source` together. A case may only go
if it is listed in `cases/retired.json` with who agreed:

```json
[{ "name": "the case's exact name", "agreedBy": "Christian, on 12 March 2027" }]
```

### What the checks refuse

| Line in the output | What it means | What to do |
| --- | --- | --- |
| `WRONG` | A case gives a different answer from the one the law gives. | Fix the rules, not the case. |
| `MOVED` | An answer changed with no new source, or a case vanished. | Put it back, or give the new source or who agreed. |
| `SLOP` | Filler or an unfinished marker is in what the farmer sees. | Finish the text or remove it. |
| `SECRET` | A file holds something that looks like a key. | Remove it and make a new key: the old one may be seen. |
| `BROKEN` | A check was weakened or crashed. | Repair the check. A check that cannot fail proves nothing. |

### When something goes wrong

- **"cases/rule-cases.json is not valid JSON"**: a comma is missing between two cases, or
  there is one too many after the last one. The message gives the position.
- **Vercel says the build failed**: open the deployment's build log. The checks print one
  line per problem, then `RESULT: checks FAILED`. The live version has not changed.
- **The hook does nothing in Claude Code**: it needs Node.js 22.18 or newer. Run
  `node --version`, then `npm run check` yourself; Vercel and GitHub run the same checks.

The cases only prove what they cover: a rule with no case is unchecked. The slop scan only
finds known markers; it does not judge whether the text is good.
