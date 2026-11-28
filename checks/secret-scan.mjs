// Check: no secrets in the code.
// The Anthropic API key lives only in Vercel's settings and in .env.local, never in a file
// that is saved to the repository. This reads every file git would save (or, with no git,
// every file outside node_modules, dist and .git) and flags anything that looks like a key.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, sep } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const PATTERNS = [
  { pattern: /sk-ant-[A-Za-z0-9_-]{20,}/, why: "Anthropic API key" },
  { pattern: /\bsk-[A-Za-z0-9]{32,}\b/, why: "OpenAI-style API key" },
  { pattern: /\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}\b|github_pat_[A-Za-z0-9_]{30,}/, why: "GitHub token" },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/, why: "AWS access key" },
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: "private key" },
];
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".vercel"]);
const TEXT = /\.(html|js|mjs|cjs|jsx|ts|tsx|css|json|md|txt|yml|yaml|bat|svg|webmanifest|env|local)$|(^|[\\/])\.env[^\\/]*$/;

// Returns the reasons a single line looks like a secret. Empty list: the line is clean.
export function findSecret(line) {
  return PATTERNS.filter((p) => p.pattern.test(line)).map((p) => p.why);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [relative(root, path).split(sep).join("/")];
  });
}

// Files git would save: tracked ones plus new ones that are not ignored.
function filesToScan() {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split("\n").filter(Boolean);
  } catch {
    return walk(root);
  }
}

export function secretScan() {
  const files = filesToScan().filter((f) => TEXT.test(f));
  const problems = [];
  let read = 0;
  for (const file of files) {
    let text;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue; // listed by git but deleted on disk
    }
    read += 1;
    text.split("\n").forEach((line, i) => {
      for (const why of findSecret(line)) {
        problems.push(`${file} line ${i + 1}: looks like a ${why}. Remove it, and make a new key: this one may be seen.`);
      }
    });
  }
  return { files: read, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = secretScan();
  console.log(`Secret scan: ${result.files} files read, ${result.problems.length} problems`);
  for (const p of result.problems) console.log(`  SECRET ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
