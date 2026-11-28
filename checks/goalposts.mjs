// Check: nobody moved the goalposts.
// Compares the legal cases with the last saved version. An expected answer (or the entry
// it belongs to) may only change together with a new "source", and a case may only
// disappear if it is listed in cases/retired.json with who agreed. This stops the quiet
// fix: editing the right answer, or deleting the case, instead of fixing the rules.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CASES_FILE, readCases } from "./rule-tests.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const RETIRED_FILE = "cases/retired.json";

function tryGit(args) {
  try {
    const out = execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return { ok: true, out: out.trim() };
  } catch {
    return { ok: false, out: "" };
  }
}

// Which earlier version do we compare with?
//   in the GitHub pipeline: the version before this change (BASELINE_REF, else HEAD~1)
//   on a laptop:            the last commit, so unsaved edits are compared with it
//   on Vercel:              there is no version history; the GitHub pipeline compares
function findBaseline() {
  if (!tryGit(["rev-parse", "--is-inside-work-tree"]).ok) {
    return { text: null, note: "no version history here, nothing to compare with" };
  }
  if (!tryGit(["rev-parse", "--verify", "HEAD"]).ok) {
    return { text: null, note: "no saved version yet, nothing to compare with" };
  }
  const inPipeline = Boolean(process.env.GITHUB_ACTIONS);
  const wanted = (process.env.BASELINE_REF || "").trim();
  const refs = [];
  if (wanted && !/^0+$/.test(wanted)) refs.push(wanted);
  refs.push(inPipeline ? "HEAD~1" : "HEAD");

  for (const ref of refs) {
    if (!tryGit(["rev-parse", "--verify", `${ref}^{commit}`]).ok) continue;
    const shown = tryGit(["show", `${ref}:${CASES_FILE}`]);
    if (!shown.ok) return { text: null, note: "the cases file is new, nothing to compare with" };
    return { text: shown.out, note: null };
  }
  const commits = Number(tryGit(["rev-list", "--count", "HEAD"]).out || "0");
  if (commits <= 1) return { text: null, note: "this is the first version, nothing to compare with" };
  return { cannotCompare: true };
}

// The comparison itself, with no files or git involved, so the self-test can prove it
// still catches a moved answer.
export function compareCases(before, now, retired) {
  const retiredOk = new Set(
    (Array.isArray(retired) ? retired : [])
      .filter((r) => r && r.name && r.agreedBy && String(r.agreedBy).trim() !== "")
      .map((r) => r.name),
  );
  const nowByName = new Map(now.filter((c) => c && c.name).map((c) => [c.name, c]));
  const problems = [];
  for (const old of before) {
    if (!old || !old.name) continue;
    const current = nowByName.get(old.name);
    if (!current) {
      if (!retiredOk.has(old.name)) {
        problems.push(
          `"${old.name}" was removed. A case may only go if a person agrees: list it in ${RETIRED_FILE} with "name" and "agreedBy".`,
        );
      }
      continue;
    }
    const changed = ["entry", "records", "expect"].some(
      (key) => JSON.stringify(old[key]) !== JSON.stringify(current[key]),
    );
    if (changed && String(old.source) === String(current.source)) {
      problems.push(
        `"${old.name}": the entry or the expected answer changed, but "source" did not. If the law really changed, give the new source. If not, fix the rules instead.`,
      );
    }
  }
  return problems;
}

export function goalposts() {
  const baseline = findBaseline();
  if (baseline.cannotCompare) {
    return { compared: false, note: "", problems: ["the earlier version of the cases could not be read, so changed answers cannot be ruled out."] };
  }
  if (baseline.text === null) return { compared: false, note: baseline.note, problems: [] };

  const before = readCases(baseline.text).cases;
  if (!before) return { compared: false, note: "the earlier cases file was not readable, nothing to compare with", problems: [] };

  let nowText;
  try {
    nowText = readFileSync(join(root, CASES_FILE), "utf8");
  } catch {
    return { compared: true, note: "", problems: [`${CASES_FILE} is gone. The cases are the proof; they cannot be removed.`] };
  }
  const now = readCases(nowText).cases;
  if (!now) return { compared: false, note: "the cases file is not readable (see the legal rules check)", problems: [] };

  let retired = [];
  const retiredPath = join(root, RETIRED_FILE);
  if (existsSync(retiredPath)) {
    try {
      retired = JSON.parse(readFileSync(retiredPath, "utf8"));
    } catch (error) {
      return { compared: true, note: "", problems: [`${RETIRED_FILE} is not valid JSON: ${error.message}`] };
    }
  }
  return { compared: true, note: "", problems: compareCases(before, now, retired) };
}

export function describe(result) {
  return result.problems.length > 0
    ? "Confirmed answers: CHANGED without a new source"
    : result.compared
      ? "Confirmed answers: none changed without a new source"
      : `Confirmed answers: not compared (${result.note})`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = goalposts();
  console.log(describe(result));
  for (const p of result.problems) console.log(`  MOVED  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
