// Check: reading with Claude (src/assistant/claude-reader.ts and api/read.ts).
// Claude's answer is a proposal, never the truth: only a field and a fertilizer from the
// farm's own lists, a positive amount and a real date may come through, amounts are
// converted by our own code, and a bill's date is never taken as the day it was spread.
// The server must keep its API key to itself and only serve the dashboard's own pages.
// These checks never call Claude: its answers are written out below.
import { fileURLToPath } from "node:url";
import { toReading } from "../src/assistant/claude-reader.ts";
import { FIELDS, PRODUCTS } from "../src/domain/farm.ts";
import { checkRequest, makeHandler, replySchema, userContent } from "../api/read.ts";

const TODAY = "2026-11-28"; // a Saturday
const ctx = { fields: FIELDS, products: PRODUCTS, today: TODAY };
const answer = (parts) => ({
  summary: "",
  fieldId: null,
  productId: null,
  quantity: null,
  appliedDate: null,
  plan: false,
  questions: [],
  assumptions: [],
  ...parts,
});

export const READER_TESTS = [
  {
    name: "a clear note comes through as said",
    reply: answer({ fieldId: "F01", productId: "dairy-slurry", quantity: { value: 20, unit: "m3" }, appliedDate: "2026-11-27" }),
    expect: { fieldId: "F01", productId: "dairy-slurry", amount: 20, appliedDate: "2026-11-27", missing: [], plan: false },
  },
  {
    name: "a field that is not on the farm is dropped and asked for",
    reply: answer({ fieldId: "F99", productId: "can", quantity: { value: 200, unit: "kg" } }),
    expect: { fieldId: undefined, missing: ["field"] },
  },
  {
    name: "a fertilizer that is not on the farm's list is dropped",
    reply: answer({ fieldId: "F01", productId: "urea", quantity: { value: 100, unit: "kg" } }),
    expect: { productId: undefined, missingHas: "product" },
  },
  {
    name: "tonnes of CAN are converted to kg by our code, and the farmer is told",
    reply: answer({ fieldId: "F02", productId: "can", quantity: { value: 2, unit: "t" } }),
    expect: { amount: 2000, noteContains: "2 t = 2000 kg" },
  },
  {
    name: "tonnes of slurry are not turned into m³: it asks",
    reply: answer({ fieldId: "F05", productId: "dairy-slurry", quantity: { value: 5, unit: "t" } }),
    expect: { amount: undefined, askContains: "How many m³" },
  },
  {
    name: "a negative amount is dropped",
    reply: answer({ fieldId: "F01", productId: "can", quantity: { value: -300, unit: "kg" } }),
    expect: { amount: undefined, missingHas: "amount" },
  },
  {
    name: "an amount given as text is dropped",
    reply: answer({ fieldId: "F01", productId: "can", quantity: { value: "200", unit: "kg" } }),
    expect: { amount: undefined },
  },
  {
    name: "a date that does not exist is dropped; a note with no day means today",
    reply: answer({ fieldId: "F01", productId: "can", quantity: { value: 200, unit: "kg" }, appliedDate: "2026-02-30" }),
    expect: { appliedDate: TODAY, noteContains: "today is used" },
  },
  {
    name: "what earlier messages gave is kept when the answer leaves it out",
    previous: { fieldId: "F02", appliedDate: "2026-11-27" },
    reply: answer({ productId: "cattle-manure", quantity: { value: 10, unit: "t" } }),
    expect: { fieldId: "F02", productId: "cattle-manure", amount: 10, appliedDate: "2026-11-27", missing: [] },
  },
  {
    name: "a day after today is a plan",
    reply: answer({ fieldId: "F08", productId: "dairy-slurry", quantity: { value: 10, unit: "m3" }, appliedDate: "2027-02-10" }),
    expect: { plan: true },
  },
  {
    name: "a photo of a bill does not use today as the day it was spread: it asks for field and day",
    kind: "photo",
    reply: answer({ summary: "Delivery note, 3 March 2026: 2,000 kg KAS 27 % N.", productId: "can", quantity: { value: 2000, unit: "kg" } }),
    expect: { appliedDate: undefined, productId: "can", amount: 2000, askContains: "Which field did it go on, and on which day" },
  },
  {
    name: "Claude's questions and notes are kept to short plain texts",
    reply: answer({ questions: ["Which slurry was it?", 42, ""], assumptions: ["x".repeat(1000)] }),
    expect: { askContains: "Which slurry was it?", questionCount: 1, longestNote: 300 },
  },
  {
    name: "an answer that is not an object is refused, so the built-in reader takes over",
    reply: "Sure! Church Lane, 20 m3.",
    expect: { throws: true },
  },
];

function readerProblems() {
  const problems = [];
  let passed = 0;
  for (const t of READER_TESTS) {
    let r;
    try {
      r = toReading(t.reply, ctx, t.previous ?? {}, t.kind ?? "note");
    } catch (error) {
      if (t.expect.throws) passed += 1;
      else problems.push(`${t.name}: stopped with an error: ${error.message}`);
      continue;
    }
    const e = t.expect;
    const wrong = [];
    if (e.throws) wrong.push("should have been refused, but was accepted");
    for (const key of ["fieldId", "productId", "amount", "appliedDate"]) {
      if (key in e && r.draft[key] !== e[key]) wrong.push(`${key} should be ${e[key]}, got ${r.draft[key]}`);
    }
    if ("missing" in e && JSON.stringify(r.missing) !== JSON.stringify(e.missing)) {
      wrong.push(`missing should be ${JSON.stringify(e.missing)}, got ${JSON.stringify(r.missing)}`);
    }
    if (e.missingHas && !r.missing.includes(e.missingHas)) wrong.push(`missing should include ${e.missingHas}, got ${JSON.stringify(r.missing)}`);
    if ("plan" in e && r.plan !== e.plan) wrong.push(`plan should be ${e.plan}, got ${r.plan}`);
    if (e.askContains && !r.questions.some((q) => q.includes(e.askContains))) wrong.push(`should ask "${e.askContains}", asked ${JSON.stringify(r.questions)}`);
    if (e.noteContains && !r.assumptions.some((a) => a.includes(e.noteContains))) wrong.push(`should note "${e.noteContains}", noted ${JSON.stringify(r.assumptions)}`);
    if ("questionCount" in e && r.questions.length !== e.questionCount) wrong.push(`should keep ${e.questionCount} question(s), kept ${r.questions.length}`);
    if ("longestNote" in e && Math.max(...r.assumptions.map((a) => a.length)) > e.longestNote) wrong.push(`notes should be cut to ${e.longestNote} characters`);
    if (wrong.length === 0) passed += 1;
    else for (const w of wrong) problems.push(`${t.name}: ${w}`);
  }
  return { passed, total: READER_TESTS.length, problems };
}

// ---------- the server ----------

const ORIGIN = "https://field-records.test";
const goodBody = {
  kind: "note",
  notes: ["20 m3 dairy slurry on Church Lane yesterday"],
  today: TODAY,
  fields: FIELDS.map(({ id, name }) => ({ id, name })),
  products: PRODUCTS.map(({ id, label, unit }) => ({ id, label, unit })),
  previous: {},
};
const post = (body, headers = { origin: ORIGIN, host: "field-records.test" }) =>
  new Request(`${ORIGIN}/api/read`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

async function serverProblems() {
  const problems = [];
  let passed = 0;
  let asked = null;
  const fakeClaude = async (req, key) => {
    asked = { req, key };
    return answer({ fieldId: "F01" });
  };
  const withKey = makeHandler(fakeClaude, () => "test-key");
  const withoutKey = makeHandler(fakeClaude, () => undefined);

  const cases = [
    ["GET is refused", () => withKey(new Request(`${ORIGIN}/api/read`)), 405],
    ["a request from another site is refused", () => withKey(post(goodBody, { origin: "https://elsewhere.test", host: "field-records.test" })), 403],
    ["a request without an Origin is refused", () => withKey(post(goodBody, { host: "field-records.test" })), 403],
    ["without an API key it says so and asks Claude nothing", () => withoutKey(post(goodBody)), 503],
    ["a body that is not JSON is refused", () => withKey(new Request(`${ORIGIN}/api/read`, { method: "POST", headers: { origin: ORIGIN, host: "field-records.test" }, body: "{" })), 400],
    ["an unknown kind is refused", () => withKey(post({ ...goodBody, kind: "email" })), 400],
    ["a photo request without a photo is refused", () => withKey(post({ ...goodBody, kind: "photo" })), 400],
    ["a note over 1000 characters is refused", () => withKey(post({ ...goodBody, notes: ["x".repeat(1001)] })), 400],
    ["a good note is read", () => withKey(post(goodBody)), 200],
  ];
  for (const [name, run, status] of cases) {
    asked = null;
    try {
      const response = await run();
      const body = await response.json();
      const wrong = [];
      if (response.status !== status) wrong.push(`status should be ${status}, got ${response.status}`);
      if (status !== 200 && asked) wrong.push("Claude was asked anyway");
      if (JSON.stringify(body).includes("test-key")) wrong.push("the API key was sent back");
      if (status === 200 && body.reply?.fieldId !== "F01") wrong.push("Claude's answer did not come back");
      if (wrong.length === 0) passed += 1;
      else for (const w of wrong) problems.push(`server, ${name}: ${w}`);
    } catch (error) {
      problems.push(`server, ${name}: stopped with an error: ${error.message}`);
    }
  }

  // Claude can only answer with the farm's own fields and fertilizers.
  const schema = replySchema(["F01", "F02"], ["can"]);
  const fieldIds = schema.properties.fieldId.anyOf[0].enum;
  const productIds = schema.properties.productId.anyOf[0].enum;
  if (JSON.stringify(fieldIds) === '["F01","F02"]' && JSON.stringify(productIds) === '["can"]') passed += 1;
  else problems.push(`server, the answer's field and fertilizer ids should be the farm's own, got ${JSON.stringify({ fieldIds, productIds })}`);

  // The message gives today's date with its weekday, so "last Monday" can be worked out.
  const checked = checkRequest(goodBody);
  const text = typeof checked === "string" ? checked : userContent(checked).find((b) => b.type === "text")?.text ?? "";
  if (text.includes("Saturday, 2026-11-28") && text.includes("20 m3 dairy slurry on Church Lane yesterday")) passed += 1;
  else problems.push(`server, the message to Claude should carry today's date and the note, got ${JSON.stringify(text)}`);

  return { passed, total: cases.length + 2, problems };
}

export async function readerTests() {
  const a = readerProblems();
  const b = await serverProblems();
  return { passed: a.passed + b.passed, total: a.total + b.total, problems: [...a.problems, ...b.problems] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await readerTests();
  console.log(`Claude reader: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
