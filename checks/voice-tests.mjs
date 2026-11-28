// Check: voice mode (src/assistant/voice.ts and the readers' "no day was said" signal).
// Replies read aloud must sound right ("cubic metres", not "m three"), and when a spoken
// note gives no day, the readers must say so, so the assistant asks instead of guessing.
import { fileURLToPath } from "node:url";
import { forSpeech, sentences } from "../src/assistant/voice.ts";
import { parseNote } from "../src/assistant/parser.ts";
import { toReading } from "../src/assistant/claude-reader.ts";
import { FIELDS, PRODUCTS } from "../src/domain/farm.ts";

const TODAY = "2026-11-28";
const ctx = { fields: FIELDS, products: PRODUCTS, today: TODAY };

export const SPEECH_TESTS = [
  ["Record 20 m³ dairy slurry on Church Lane", "Record 20 cubic metres dairy slurry on Church Lane"],
  ["17.3 kg N per hectare.", "17.3 kilograms of nitrogen per hectare."],
  ["harvested on 2026-07-28; no nitrogen", "harvested on 28 July 2026; no nitrogen"],
  ["Record 200 kg can on Long Acres", "Record 200 kilograms of C A N on Long Acres"],
  ["10 t cattle manure", "10 tonnes cattle manure"],
  ["How much in m³?", "How much in cubic metres?"],
  ["Which fertilizer: CAN, dairy slurry", "Which fertilizer: C A N, dairy slurry"],
  ["KAS 27 % N", "KAS 27 percent N"],
];

const answer = (parts) => ({ summary: "", fieldId: null, productId: null, quantity: null, appliedDate: null, plan: false, questions: [], assumptions: [], ...parts });
const full = { fieldId: "F01", productId: "dairy-slurry", quantity: { value: 20, unit: "m3" } };

export const DAY_TESTS = [
  ["built-in reader, no day said", () => parseNote("20 m3 dairy slurry on Church Lane", ctx).dayGuessed, true],
  ["built-in reader, a day said", () => parseNote("20 m3 dairy slurry on Church Lane yesterday", ctx).dayGuessed, false],
  ["built-in reader, the day came earlier", () => parseNote("20 m3 dairy slurry", ctx, { fieldId: "F01", appliedDate: "2026-11-27" }).dayGuessed, false],
  ["Claude reader, no day said", () => toReading(answer(full), ctx, {}, "note").dayGuessed, true],
  ["Claude reader, a day said", () => toReading(answer({ ...full, appliedDate: "2026-11-27" }), ctx, {}, "note").dayGuessed, false],
  ["Claude reader, a photo is never given today", () => toReading(answer(full), ctx, {}, "photo").dayGuessed, false],
];

export function voiceTests() {
  const problems = [];
  let passed = 0;
  for (const [written, spoken] of SPEECH_TESTS) {
    const got = forSpeech(written);
    if (got === spoken) passed += 1;
    else problems.push(`"${written}" should be read as "${spoken}", got "${got}"`);
  }
  const parts = sentences("Which field was it? How much in m³? Save it.");
  if (parts.length === 3) passed += 1;
  else problems.push(`a reply of three sentences should be read in 3 pieces, got ${JSON.stringify(parts)}`);
  for (const [name, run, want] of DAY_TESTS) {
    let got;
    try {
      got = run() === true;
    } catch (error) {
      problems.push(`${name}: stopped with an error: ${error.message}`);
      continue;
    }
    if (got === want) passed += 1;
    else problems.push(`${name}: "no day was said" should be ${want}, got ${got}`);
  }
  return { passed, total: SPEECH_TESTS.length + 1 + DAY_TESTS.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = voiceTests();
  console.log(`Voice: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
