// Runs every check. This one command is what the Claude Code hook calls, and what you run
// before you deploy. A check that crashes counts as failed: when in doubt, it is not done.
import { fileURLToPath } from "node:url";
import { selfTest } from "./self-test.mjs";
import { ruleTests } from "./rule-tests.mjs";
import { parserTests } from "./parser-tests.mjs";
import { appTests } from "./app-tests.mjs";
import { slopScan } from "./slop-scan.mjs";

function safely(name, check, lines) {
  try {
    return check();
  } catch (error) {
    lines.push(`${name}: CRASHED`, `  BROKEN ${error.message}`);
    return null;
  }
}

// For checks that return { passed, total, problems }.
function counted(name, check, lines) {
  const result = safely(name, check, lines);
  if (!result) return false;
  lines.push(`${name}: ${result.passed} of ${result.total} correct`);
  lines.push(...result.problems.map((p) => `  WRONG  ${p}`));
  return result.problems.length === 0;
}

export function runAll() {
  const lines = [];
  let ok = true;

  const self = safely("Self-test", selfTest, lines);
  if (!self) ok = false;
  else {
    lines.push(self.problems.length === 0 ? "Self-test: the checks can still fail" : "Self-test: FAILED");
    lines.push(...self.problems.map((p) => `  BROKEN ${p}`));
    if (self.problems.length > 0) ok = false;
  }

  if (!counted("Legal rules", ruleTests, lines)) ok = false;
  if (!counted("Note reader", parserTests, lines)) ok = false;
  if (!counted("App install", appTests, lines)) ok = false;

  const scan = safely("Slop scan", slopScan, lines);
  if (!scan) ok = false;
  else {
    lines.push(`Slop scan: ${scan.files} files read, ${scan.problems.length} problems`);
    lines.push(...scan.problems.map((p) => `  SLOP   ${p}`));
    if (scan.problems.length > 0) ok = false;
  }

  lines.push(ok ? "RESULT: all checks passed" : "RESULT: checks FAILED. Not done yet.");
  return { ok, report: lines.join("\n") };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = runAll();
  console.log(result.report);
  process.exit(result.ok ? 0 : 1);
}
