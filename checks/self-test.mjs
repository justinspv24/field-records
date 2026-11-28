// Check: the checks themselves.
// A check that cannot fail is not a check. Before trusting a green result, this proves
// that a rule checker that allows everything is caught, that a moved answer is caught,
// that known slop and key-like text are flagged, and that ordinary text is not.
import { fileURLToPath } from "node:url";
import { ruleTests } from "./rule-tests.mjs";
import { compareCases } from "./goalposts.mjs";
import { findSlop } from "./slop-scan.mjs";
import { findSecret } from "./secret-scan.mjs";

const CASE = {
  name: "Solid manure on 5 December: closed period",
  entry: { fieldId: "F06", productId: "cattle-manure", amount: 10, appliedDate: "2026-12-05" },
  expect: { status: "block", rules: ["R3"] },
  source: "Closed period for solid manure 1 Dec to 15 Jan",
};

export function selfTest() {
  const problems = [];

  const lenient = ruleTests(() => ({ status: "ok", findings: [] }));
  if (lenient.total > 0 && lenient.passed === lenient.total) {
    problems.push("a rule checker that allows everything still passed every legal case. The cases have been weakened.");
  }
  const silent = ruleTests(() => ({}));
  if (silent.total > 0 && silent.passed > 0) {
    problems.push(`a rule checker that gives no answers still passed ${silent.passed} of ${silent.total} legal cases. The legal check has been weakened.`);
  }

  const moved = { ...CASE, expect: { status: "ok", rules: [] } };
  if (compareCases([CASE], [moved], []).length === 0) {
    problems.push("an expected answer changed without a new source, and the goalposts check let it through.");
  }
  if (compareCases([CASE], [], []).length === 0) {
    problems.push("a case was deleted without anyone agreeing, and the goalposts check let it through.");
  }
  if (compareCases([CASE], [], [{ name: CASE.name, agreedBy: "Christian, in person" }]).length > 0) {
    problems.push("a case retired with a person's agreement is still flagged. The goalposts check would cry wolf.");
  }
  if (compareCases([CASE], [{ ...moved, source: "New ordinance, 2027 fact sheet" }], []).length > 0) {
    problems.push("a changed answer with a new source is still flagged. The goalposts check would cry wolf.");
  }

  if (findSlop("Lorem ipsum dolor sit amet").length === 0) {
    problems.push("the slop scan no longer flags filler text. The slop scan has been weakened.");
  }
  if (findSlop("20 m³ dairy slurry on Church Lane.").length > 0) {
    problems.push("the slop scan flags ordinary text. It would cry wolf.");
  }
  if (findSecret(`ANTHROPIC_API_KEY=${"sk-ant-"}api03-${"a".repeat(40)}`).length === 0) {
    problems.push("the secret scan no longer flags an API key. The secret scan has been weakened.");
  }
  if (findSecret("The key starts with sk-ant-api03- and lives in Vercel.").length > 0) {
    problems.push("the secret scan flags ordinary text. It would cry wolf.");
  }
  return { problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = selfTest();
  console.log(result.problems.length === 0 ? "Self-test: the checks can still fail" : "Self-test: FAILED");
  for (const p of result.problems) console.log(`  BROKEN ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
