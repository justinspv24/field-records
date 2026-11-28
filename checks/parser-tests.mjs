// Check: the assistant's built-in note reader (src/assistant/parser.ts).
// It must take only what is clearly said, ask about the rest, and never guess a field
// or a fertilizer. "Today" is fixed so the dates are stable.
import { fileURLToPath } from "node:url";
import { parseNote, readConfirmation } from "../src/assistant/parser.ts";
import { FIELDS, PRODUCTS } from "../src/domain/farm.ts";

const TODAY = "2026-11-28"; // a Saturday
const ctx = { fields: FIELDS, products: PRODUCTS, today: TODAY };

export const PARSER_TESTS = [
  {
    say: "20 cubic metres of dairy slurry on Church Lane today",
    expect: { fieldId: "F01", productId: "dairy-slurry", amount: 20, appliedDate: "2026-11-28", missing: [], plan: false },
  },
  {
    say: "200 kg CAN on Long Acres yesterday",
    expect: { fieldId: "F02", productId: "can", amount: 200, appliedDate: "2026-11-27", missing: [] },
  },
  {
    say: "Plan 10 m³ dairy slurry on Mill Lane on 30 September",
    // Planning a day that has passed this year means next year.
    expect: { fieldId: "F08", amount: 10, appliedDate: "2027-09-30", plan: true },
  },
  {
    say: "2 dt calcium ammonium nitrate on field 3 on 15 april",
    expect: { fieldId: "F03", productId: "can", amount: 200, appliedDate: "2026-04-15" },
  },
  {
    say: "slurry on Church Lane",
    expect: { fieldId: "F01", productId: undefined, askContains: "dairy slurry or bull slurry" },
  },
  {
    say: "20 m3 dairy slurry",
    expect: { fieldId: undefined, missing: ["field"] },
  },
  {
    say: "10 t manure on Church Lane and Long Acres",
    expect: { fieldId: undefined, productId: "cattle-manure", amount: 10, askContains: "Which field" },
  },
  {
    say: "5 tonnes of dairy slurry on Sand Field",
    expect: { fieldId: "F05", amount: undefined, askContains: "How many m³" },
  },
  {
    say: "I can't stay long, 1 t manure on Sand Field",
    expect: { fieldId: "F05", productId: "cattle-manure", amount: 1 },
  },
  {
    say: "15.4. 3 t manure Cross Field",
    expect: { fieldId: "F06", amount: 3, appliedDate: "2026-04-15" },
  },
  {
    say: "last monday 100 kg can on pine field",
    expect: { fieldId: "F10", productId: "can", amount: 100, appliedDate: "2026-11-23" },
  },
  {
    say: "20 m3 dairy slurry",
    previous: { fieldId: "F01", appliedDate: "2026-11-28" },
    expect: { fieldId: "F01", productId: "dairy-slurry", amount: 20, missing: [] },
  },
  {
    say: "Plan 200 kg CAN on Long Acres on 10 February",
    expect: { fieldId: "F02", productId: "can", amount: 200, appliedDate: "2027-02-10", plan: true },
  },
  {
    say: "tomorrow 10 m3 dairy slurry on Mill Lane",
    expect: { appliedDate: "2026-11-29", plan: true },
  },
];

const CONFIRMATIONS = [
  ["yes, save it", "yes"],
  ["No, cancel that", "no"],
  ["maybe later", null],
];

export function parserTests() {
  const problems = [];
  let passed = 0;
  for (const t of PARSER_TESTS) {
    let r;
    try {
      r = parseNote(t.say, ctx, t.previous ?? {});
    } catch (error) {
      problems.push(`"${t.say}": the note reader stopped with an error: ${error.message}`);
      continue;
    }
    const wrong = [];
    for (const key of ["fieldId", "productId", "amount", "appliedDate"]) {
      if (key in t.expect && r.draft[key] !== t.expect[key]) wrong.push(`${key} should be ${t.expect[key]}, got ${r.draft[key]}`);
    }
    if ("missing" in t.expect && JSON.stringify(r.missing) !== JSON.stringify(t.expect.missing)) {
      wrong.push(`missing should be ${JSON.stringify(t.expect.missing)}, got ${JSON.stringify(r.missing)}`);
    }
    if ("plan" in t.expect && r.plan !== t.expect.plan) wrong.push(`plan should be ${t.expect.plan}, got ${r.plan}`);
    if (t.expect.askContains && !r.questions.some((q) => q.includes(t.expect.askContains))) {
      wrong.push(`should ask "${t.expect.askContains}", asked ${JSON.stringify(r.questions)}`);
    }
    if (wrong.length === 0) passed += 1;
    else for (const w of wrong) problems.push(`"${t.say}": ${w}`);
  }
  for (const [said, want] of CONFIRMATIONS) {
    const got = readConfirmation(said);
    if (got === want) passed += 1;
    else problems.push(`"${said}" should read as ${want}, got ${got}`);
  }
  return { passed, total: PARSER_TESTS.length + CONFIRMATIONS.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = parserTests();
  console.log(`Note reader: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
