#!/usr/bin/env node
// Basic CI checks: no packages, Node only. Run locally with: node tools/basic-ci.mjs
// On a pull request, set BASE_REF to the target branch (the workflow does this); then a
// passing pre-PR review (REVIEW.md) for exactly this code is required as well.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { secretScan } from "../checks/secret-scan.mjs";

const MAX_BYTES = 1_000_000;

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const files = git("ls-files").split("\n").filter(Boolean);
const problems = [];
let passed = 0;

function check(name, fn) {
  const before = problems.length;
  fn();
  const found = problems.length - before;
  console.log(`${found ? "FAIL" : "ok  "}  ${name}${found ? ` (${found})` : ""}`);
  if (!found) passed++;
}

check("JSON files are valid", () => {
  for (const f of files.filter((f) => f.endsWith(".json") || f.endsWith(".webmanifest"))) {
    try {
      JSON.parse(readFileSync(f, "utf8"));
    } catch (e) {
      problems.push(`${f}: not valid JSON (${e.message})`);
    }
  }
});

check("No secrets in the code", () => {
  problems.push(...secretScan().problems);
});

check("No .env files committed", () => {
  for (const f of files) {
    const name = f.split("/").pop();
    if (name === ".env" || (name.startsWith(".env.") && name !== ".env.example")) {
      problems.push(`${f}: environment files hold secrets. Remove it and add it to .gitignore.`);
    }
  }
});

check(`No file over ${MAX_BYTES / 1_000_000} MB`, () => {
  for (const f of files) {
    let size;
    try {
      size = statSync(f).size;
    } catch {
      continue;
    }
    if (size > MAX_BYTES) problems.push(`${f}: ${(size / 1_000_000).toFixed(1)} MB. Large files do not belong in the repo.`);
  }
});

if (process.env.BASE_REF) {
  check("Pre-PR review passed for this code", () => {
    let review;
    try {
      review = readFileSync("REVIEW.md", "utf8");
    } catch {
      problems.push("REVIEW.md is missing. Run /pre-pr-review in Claude Code before opening the PR.");
      return;
    }
    const verdict = review.match(/^Verdict:\s*(\w+)/m)?.[1];
    const sha = review.match(/^Reviewed:\s*([0-9a-f]{7,40})/m)?.[1];
    if (verdict !== "PASS") {
      problems.push(`REVIEW.md verdict is ${verdict ?? "missing"}, not PASS.`);
      return;
    }
    if (!sha) {
      problems.push("REVIEW.md has no 'Reviewed: <sha>' line.");
      return;
    }
    try {
      git("merge-base", "--is-ancestor", sha, "HEAD");
    } catch {
      problems.push(`The reviewed commit ${sha.slice(0, 7)} is not part of this branch.`);
      return;
    }
    const changed = git("diff", "--name-only", sha, "HEAD").split("\n").filter(Boolean).filter((f) => f !== "REVIEW.md");
    if (changed.length) problems.push(`Code changed after the review: ${changed.join(", ")}. Run /pre-pr-review again.`);
  });
}

console.log("");
if (problems.length) {
  for (const p of problems) console.log(`  WRONG  ${p}`);
  console.log("\nRESULT: basic CI FAILED. Not done yet.");
  process.exit(1);
}
console.log(`RESULT: basic CI passed (${passed} checks)`);
