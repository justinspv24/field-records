// Check: the legal fertilizer rules (src/domain/rules.ts).
// Node 22.18 or newer runs the TypeScript rules directly, so the dashboard and this
// check use exactly the same code.
// The cases live in cases/rule-cases.json: each one is an entry with the answer the law
// gives ("expect") and where that rule comes from ("source"). These are legal answers,
// not answers the farm has confirmed: a farm-specific rule needs Christian's confirmation
// before it goes in.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { checkEntry } from "../src/domain/rules.ts";
import { FIELDS, PRODUCTS, CROPS } from "../src/domain/farm.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CASES_FILE = "cases/rule-cases.json";

// Parses the cases file. Used for the file on disk and for the last saved version.
export function readCases(text) {
  let cases;
  try {
    cases = JSON.parse(text);
  } catch (error) {
    return {
      cases: null,
      problem:
        `${CASES_FILE} is not valid JSON: ${error.message}. ` +
        "Most often a comma is missing between two cases, or there is one too many after the last case.",
    };
  }
  if (!Array.isArray(cases)) return { cases: null, problem: `${CASES_FILE} must be a list of cases inside [ ].` };
  return { cases, problem: null };
}

// Problems with the shape of one case, before it is run. Empty list: the case is usable.
function shapeProblems(c, seen) {
  if (!c || typeof c !== "object") return ['this entry is not a case. A case has "name", "entry", "expect" and "source".'];
  if (!c.name || String(c.name).trim() === "") return ['"name" is empty. Every case needs a name, so a failure can be traced.'];
  if (seen.has(c.name)) return ["two cases have this name. Names must be different."];
  if (!c.source || String(c.source).trim() === "") return ['"source" is empty. Where does the law give this answer?'];
  if (!c.entry || typeof c.entry !== "object") return ['"entry" is missing.'];
  if (!c.expect || typeof c.expect !== "object") return ['"expect" is missing.'];
  if (typeof c.expect.status !== "string" || !Array.isArray(c.expect.rules)) {
    return ['"expect" needs a "status" and a list of "rules".'];
  }
  return [];
}

// checker: the function under test. The self-test passes a broken one on purpose.
export function ruleTests(checker = checkEntry) {
  let text;
  try {
    text = readFileSync(join(root, CASES_FILE), "utf8");
  } catch (error) {
    return { passed: 0, total: 0, problems: [`${CASES_FILE} cannot be opened: ${error.message}`] };
  }
  const { cases, problem } = readCases(text);
  if (problem) return { passed: 0, total: 0, problems: [problem] };
  if (cases.length === 0) {
    return { passed: 0, total: 0, problems: [`${CASES_FILE} has no cases. Rules with no cases are unchecked.`] };
  }

  const problems = [];
  const seen = new Set();
  let passed = 0;
  cases.forEach((t, index) => {
    const label = t && t.name ? t.name : `case ${index + 1}`;
    const shape = shapeProblems(t, seen);
    if (shape.length > 0) {
      problems.push(...shape.map((p) => `${label}: ${p}`));
      return;
    }
    seen.add(t.name);

    let got;
    try {
      got = checker(t.entry, { fields: FIELDS, products: PRODUCTS, crops: CROPS, records: t.records || [] });
    } catch (error) {
      problems.push(`${label}: the rules stopped with an error: ${error.message}`);
      return;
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
    else for (const w of wrong) problems.push(`${label}: ${w}`);
  });
  return { passed, total: cases.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = ruleTests();
  console.log(`Legal rules: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
