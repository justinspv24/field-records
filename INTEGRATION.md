# Plugging the map and the voice input into the dashboard

The dashboard (React + TypeScript, in `src/`) owns the data and the legal rules. The map and the voice input
talk to it through one object in the browser: `window.farmApp`. They never write records
themselves, so every entry goes through the same rule checks.

Run it locally (Node 22.18 or newer):

```
npm install     # once: installs the packages
npm run dev     # then open http://localhost:5173
```

## The map (branch `feature/map-dashboard`)

Mount the map into `<div id="map">` on the Fields tab (`src/components/FieldsView.tsx`).
The div stays hidden while empty and shows as soon as the map is inside it. The field cards
stay below the map; clicking a field on the map should call `farmApp.selectField(id)` so the
details panel opens.

```js
const { fields, records, selectedFieldId } = farmApp.getState();
// fields: [{ id: "F01", name, ha, crop, lastHarvest, needsCalcDone, geometry }]
// geometry: a GeoJSON Polygon, null until you draw it

farmApp.setFieldGeometry("F01", { type: "Polygon", coordinates: [[[11.0, 49.5], ...]] });
farmApp.selectField("F01");                      // when the user clicks a field on the map
farmApp.subscribe((state) => { /* redraw: colours, selection, treated fields */ });
```

- Colour a field by `field.crop` (ids in `farmApp.crops`).
- A field counts as treated when `records` has an entry with its `fieldId`.
- Use the official field size (`field.ha`), not the area of the drawn polygon.

### What is in now: the aerial map

`src/components/FieldMap.tsx` draws the fields on an aerial photo (Bavarian orthophoto DOP20,
CC BY 4.0; credit shown under the map). The outlines in `src/domain/aerial.ts` were traced
by hand on the photo and are turned into GeoJSON from the photo's bounding box, then stored with
`setFieldGeometry`, so a later Leaflet map can use the same `field.geometry`.
Clicking a field calls `selectField`; fields are coloured by crop and marked "spread" once a
record exists for the selected year.

## The voice input (branch `feature/voice-input`)

Turn the note into this object, then call `submitEntry`. Claude only extracts the fields;
the rules in `src/domain/rules.ts` decide what is allowed.

```js
const result = farmApp.submitEntry({
  fieldId: "F03",            // must be one of farmApp.getState().fields
  productId: "can",          // one of farmApp.products: can, dairy-slurry, bull-slurry, cattle-manure
  amount: 200,               // kg for can, m³ for slurry, t for manure
  appliedDate: "2026-04-15", // YYYY-MM-DD
  // recordedDate is set to today
});
// result.status: "ok" | "warn" | "block"; result.findings: [{ rule, level, message }]
// "block" means nothing was saved: read the message back to the farmer.
```

- `farmApp.previewEntry(entry)` checks without saving. Use it to confirm with the farmer first.
- If the note names an unknown field or an unclear amount, ask back. Never guess a field.
- The API key for Claude stays on a server, never in `src/` or in the repository.

## The assistant: chat and voice models

The dashboard has an Assistant drawer (buttons bottom right) that takes three kinds of input:

- **Chat:** the farmer types a note ("20 m³ dairy slurry on Church Lane on 15 April").
- **Voice:** a spoken conversation. The farmer taps the microphone and says it; the reply is
  read aloud, and when the assistant has asked something (which field, which day, "Save it?")
  it listens for the answer by itself. In voice mode it asks for the day rather than taking
  today when none was said.
- **Camera:** the farmer photographs a bill, delivery note or handwritten record.

What reads them today:

- Notes (typed or spoken) and photos are read by Claude through the dashboard's server,
  `api/read.ts`, which holds the API key (`ANTHROPIC_API_KEY`, see the README). The browser
  side, `src/assistant/claude-reader.ts`, keeps only what fits the farm. Both are tested in
  `checks/reader-tests.mjs`.
- Without a connection or a key, notes go to the rule-based reader
  (`src/assistant/parser.ts`, tested in `checks/parser-tests.mjs`).
- Speech is the browser's own recognition and synthesis (Chrome or Edge). Claude does not
  take audio; it reads the text the browser heard.

Your models replace these through three interfaces in `src/assistant/adapters.ts`.
Everything else stays the same: the assistant asks back for anything missing, shows the rule
verdict, and saves only after the farmer says yes.

```ts
// Chat model: text -> draft. Return what was clearly said; leave the rest out and the
// assistant asks for it. Never guess a field or a fertilizer.
farmApp.setNoteParser({
  name: "Team chat model",
  async parse(text, ctx, previous, earlier) {
    // ctx: { fields, products, today }; previous: what earlier messages already gave;
    // earlier: the farmer's earlier messages about this record, oldest first
    return {
      draft: { fieldId: "F01", productId: "dairy-slurry", amount: 20, appliedDate: "2026-04-15" },
      missing: [],          // any of "field" | "product" | "amount"
      plan: false,          // true when the farmer wants to plan, not record
      questions: [],        // questions for unclear parts, e.g. "Which slurry was it?"
      assumptions: [],      // short notes shown to the farmer, e.g. "Read 2 dt as 200 kg."
    };
  },
});

// Voice model, speech-to-text: call onPartial while listening, onFinal with the sentence,
// then onEnd. Return a function that stops listening.
farmApp.setSpeechInput({
  name: "Team voice model",
  available: () => true,
  listen({ onPartial, onFinal, onError, onEnd }) { /* ... */ return () => {}; },
});

// Voice model, text-to-speech. Call onEnd when the reply has been said (not when stopped):
// that is when the assistant starts listening for the answer.
farmApp.setSpeechOutput({ name: "Team voice", available: () => true, speak(text, onEnd) {}, stop() {} });

// Back to the defaults (Claude for notes, the browser for speech):
farmApp.setNoteParser(null); farmApp.setSpeechInput(null); farmApp.setSpeechOutput(null);
```

- Units: `amount` is in the fertilizer's own unit (`kg` for `can`, `m³` for the slurries,
  `t` for `cattle-manure`). Convert before returning.
- If your model runs on a server, call it from `parse` with `fetch`. Keep the API key on the
  server, never in `src/` or in the repository.
- Records saved through the assistant show "Chat" or "Voice" in the Records tab and the CSV.

## Checks

`node checks/all.mjs` must say `RESULT: all checks passed` before you merge into `main`.
The legal rules are tested against the cases in `cases/rule-cases.json` (`checks/rule-tests.mjs`).
