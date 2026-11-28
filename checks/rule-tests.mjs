// Check: the legal fertilizer rules (src/domain/rules.ts).
// Node 22.18 or newer runs the TypeScript rules directly, so the dashboard and this
// check use exactly the same code.
// Each test is an entry with the answer the law gives, and where that rule comes from.
// These are legal answers, not answers the farm has confirmed: a farm-specific rule
// needs Christian's confirmation before it goes in.
import { fileURLToPath } from "node:url";
import { checkEntry } from "../src/domain/rules.ts";
import { FIELDS, PRODUCTS, CROPS } from "../src/domain/farm.ts";

const DUV_FACT_SHEETS = "German Fertilizer Ordinance, Bavarian agriculture office fact sheets";

export const RULE_TESTS = [
  {
    name: "Slurry on wheat in April: allowed, 20 m³ x 3.9 kg = 78 kg N, 17.3 kg/ha on 4.5 ha",
    entry: { fieldId: "F01", productId: "dairy-slurry", amount: 20, appliedDate: "2026-04-15", recordedDate: "2026-04-15" },
    expect: { status: "ok", nTotal: 78, nPerHa: 17.3, rules: [] },
    source: "LfL base data 2025, table 5a: dairy slurry 3.9 kg N/m³",
  },
  {
    name: "190 kg calcium ammonium nitrate = 51.3 kg N",
    entry: { fieldId: "F02", productId: "can", amount: 190, appliedDate: "2026-03-20", recordedDate: "2026-03-20" },
    expect: { status: "ok", nTotal: 51.3, rules: [] },
    source: "Saxony state agriculture office worked example: 190 kg CAN (27 % N) = 51.3 kg N",
  },
  {
    name: "Solid manure on 5 December: closed period",
    entry: { fieldId: "F06", productId: "cattle-manure", amount: 10, appliedDate: "2026-12-05", recordedDate: "2026-12-05" },
    expect: { status: "block", rules: ["R3"] },
    source: "Closed period for solid manure and compost 1 Dec to 15 Jan (Schleswig-Holstein Chamber of Agriculture, ordinance of 2020)",
  },
  {
    name: "Nitrogen on wheat stubble after harvest: closed period",
    entry: { fieldId: "F01", productId: "can", amount: 100, appliedDate: "2026-08-15", recordedDate: "2026-08-15" },
    expect: { status: "block", rules: ["R3"] },
    source: `Arable: from harvest of the main crop to 31 January (${DUV_FACT_SHEETS})`,
  },
  {
    name: "Rapeseed autumn exception: 8.5 kg N/ha and 4.2 kg ammonium N/ha on 1 September is allowed",
    entry: { fieldId: "F08", productId: "dairy-slurry", amount: 10, appliedDate: "2026-09-01", recordedDate: "2026-09-01" },
    expect: { status: "ok", nTotal: 39, nPerHa: 8.5, rules: [] },
    source: "Exception up to 60 kg total N / 30 kg ammonium N (Bamberg agriculture office fact sheet)",
  },
  {
    name: "Rapeseed autumn exception exceeded: 67.8 kg N/ha is over 60",
    entry: { fieldId: "F08", productId: "dairy-slurry", amount: 80, appliedDate: "2026-09-01", recordedDate: "2026-09-01" },
    expect: { status: "block", nPerHa: 67.8, rules: ["R3"] },
    source: "Exception up to 60 kg total N / 30 kg ammonium N (Bamberg agriculture office fact sheet)",
  },
  {
    name: "Rapeseed after 1 October: the exception no longer applies",
    entry: { fieldId: "F08", productId: "dairy-slurry", amount: 5, appliedDate: "2026-10-05", recordedDate: "2026-10-05" },
    expect: { status: "block", rules: ["R3"] },
    source: `Arable closed period (${DUV_FACT_SHEETS}); exception window until 1 October`,
  },
  {
    name: "Recorded 5 days after spreading: saved with a warning",
    entry: { fieldId: "F01", productId: "can", amount: 100, appliedDate: "2026-04-10", recordedDate: "2026-04-15" },
    expect: { status: "warn", rules: ["R1"] },
    source: "Record no later than two days after each application (Bavarian agriculture office fact sheets)",
  },
  {
    name: "Unknown field: rejected, no guessing",
    entry: { fieldId: "F99", productId: "can", amount: 100, appliedDate: "2026-04-15", recordedDate: "2026-04-15" },
    expect: { status: "block", rules: ["INPUT"] },
    source: "Our own rule: the helper never guesses a field",
  },
  {
    name: "Organic N cap: 8478.6 kg earlier + 78 kg = 171.1 kg/ha on 50 ha, over 170",
    entry: { fieldId: "F05", productId: "dairy-slurry", amount: 20, appliedDate: "2026-04-15", recordedDate: "2026-04-15" },
    records: [{ fieldId: "F04", productId: "dairy-slurry", amount: 2174, appliedDate: "2026-03-01", recordedDate: "2026-03-01" }],
    expect: { status: "block", organicNPerHa: 171.1, rules: ["R2"] },
    source: "170 kg total N/ha/year from organic fertilizers, farm average (LfL fertilizer ordinance fact sheet)",
  },
  {
    name: "Nitrogen in January: closed period",
    entry: { fieldId: "F01", productId: "can", amount: 100, appliedDate: "2027-01-15", recordedDate: "2027-01-15" },
    expect: { status: "block", rules: ["R3"] },
    source: `Arable closed period ends 31 January (${DUV_FACT_SHEETS})`,
  },
  {
    name: "Nitrogen on 10 February: allowed again",
    entry: { fieldId: "F01", productId: "can", amount: 100, appliedDate: "2027-02-10", recordedDate: "2027-02-10" },
    expect: { status: "ok", nTotal: 27, rules: [] },
    source: `Arable closed period ends 31 January (${DUV_FACT_SHEETS})`,
  },
  {
    name: "Field without a fertilizer-needs calculation: saved with a warning",
    entry: { fieldId: "F13", productId: "can", amount: 100, appliedDate: "2026-04-15", recordedDate: "2026-04-15" },
    expect: { status: "warn", rules: ["R5"] },
    source: "Needs calculation required above 50 kg N or 30 kg P2O5 per ha and year (LfL)",
  },
  {
    name: "Spread after it was recorded: rejected",
    entry: { fieldId: "F01", productId: "can", amount: 100, appliedDate: "2026-04-16", recordedDate: "2026-04-15" },
    expect: { status: "block", rules: ["INPUT"] },
    source: "Our own rule: an application cannot be recorded before it happens",
  },
  {
    name: "Amount of 0: rejected",
    entry: { fieldId: "F01", productId: "can", amount: 0, appliedDate: "2026-04-15", recordedDate: "2026-04-15" },
    expect: { status: "block", rules: ["INPUT"] },
    source: "Our own rule: an amount must be above 0",
  },
];

// checker: the function under test. The self-check below passes a broken one on purpose.
export function ruleTests(checker = checkEntry) {
  const problems = [];
  let passed = 0;
  for (const t of RULE_TESTS) {
    let got;
    try {
      got = checker(t.entry, { fields: FIELDS, products: PRODUCTS, crops: CROPS, records: t.records || [] });
    } catch (error) {
      problems.push(`${t.name}: the rules stopped with an error: ${error.message}`);
      continue;
    }
    const wrong = [];
    if (got?.status !== t.expect.status) wrong.push(`status should be ${t.expect.status}, the rules say ${got?.status}`);
    for (const key of ["nTotal", "nPerHa", "organicNPerHa"]) {
      if (key in t.expect && got?.[key] !== t.expect[key]) wrong.push(`${key} should be ${t.expect[key]}, the rules say ${got?.[key]}`);
    }
    const gotRules = [...new Set((got?.findings || []).map((f) => f.rule))].sort().join(",");
    const wantRules = [...t.expect.rules].sort().join(",");
    if (gotRules !== wantRules) wrong.push(`rules hit should be [${wantRules}], the rules say [${gotRules}]`);
    if (wrong.length === 0) passed += 1;
    else for (const w of wrong) problems.push(`${t.name}: ${w}`);
  }
  // A check that cannot fail proves nothing: a checker that allows everything must fail.
  if (checker === checkEntry) {
    const lenient = ruleTests(() => ({ status: "ok", findings: [] }));
    if (lenient.passed === lenient.total) {
      problems.push("a checker that allows everything still passed every legal test. The tests have been weakened.");
    }
  }
  return { passed, total: RULE_TESTS.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = ruleTests();
  console.log(`Legal rules: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
