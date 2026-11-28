// Runs every check. This one command is what the Claude Code hook, the GitHub pipeline and
// the Vercel build all call, so "it passed on my laptop" and "it went live" mean the same thing. A check that crashes counts as failed: when in doubt, it is not done.
import { fileURLToPath } from "node:url";
import { selfTest } from "./self-test.mjs";
import { ruleTests } from "./rule-tests.mjs";
import { parserTests } from "./parser-tests.mjs";
import { readerTests } from "./reader-tests.mjs";
import { voiceTests } from "./voice-tests.mjs";
import { appTests } from "./app-tests.mjs";
import { slopScan } from "./slop-scan.mjs";
import { secretScan } from "./secret-scan.mjs";
import { goalposts, describe } from "./goalposts.mjs";

async function safely(name, check, lines) {
  try {
    return await check();
  } catch (error) {
    lines.push(`${name}: CRASHED`, `  BROKEN ${error.message}`);
    return null;
  }
}

// For checks that return { passed, total, problems }.
async function counted(name, check, lines) {
  const result = await safely(name, check, lines);
  if (!result) return false;
  lines.push(`${name}: ${result.passed} of ${result.total} correct`);
  lines.push(...result.problems.map((p) => `  WRONG  ${p}`));
  return result.problems.length === 0;
}

export async function runAll() {
  const lines = [];
  let ok = true;

  const self = await safely("Self-test", selfTest, lines);
  if (!self) ok = false;
  else {
    lines.push(self.problems.length === 0 ? "Self-test: the checks can still fail" : "Self-test: FAILED");
    lines.push(...self.problems.map((p) => `  BROKEN ${p}`));
    if (self.problems.length > 0) ok = false;
  }

  if (!(await counted("Legal rules", ruleTests, lines))) ok = false;
  const posts = await safely("Confirmed answers", goalposts, lines);
  if (!posts) ok = false;
  else {
    lines.push(describe(posts));
    lines.push(...posts.problems.map((p) => `  MOVED  ${p}`));
    if (posts.problems.length > 0) ok = false;
  }

  if (!(await counted("Note reader", parserTests, lines))) ok = false;
  if (!(await counted("Claude reader", readerTests, lines))) ok = false;
  if (!(await counted("Voice", voiceTests, lines))) ok = false;
  if (!(await counted("App install", appTests, lines))) ok = false;

  const scan = await safely("Slop scan", slopScan, lines);
  if (!scan) ok = false;
  else {
    lines.push(`Slop scan: ${scan.files} files read, ${scan.problems.length} problems`);
    lines.push(...scan.problems.map((p) => `  SLOP   ${p}`));
    if (scan.problems.length > 0) ok = false;
  }

  const secrets = await safely("Secret scan", secretScan, lines);
  if (!secrets) ok = false;
  else {
    lines.push(`Secret scan: ${secrets.files} files read, ${secrets.problems.length} problems`);
    lines.push(...secrets.problems.map((p) => `  SECRET ${p}`));
    if (secrets.problems.length > 0) ok = false;
  }

  lines.push(ok ? "RESULT: all checks passed" : "RESULT: checks FAILED. Not done yet.");
  return { ok, report: lines.join("\n") };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await runAll();
  console.log(result.report);
  process.exit(result.ok ? 0 : 1);
}
