# Rules for working in this project

This dashboard keeps a farm's fertilizer records under the German Fertilizer Ordinance.
A wrong answer can cost the farmer a fine, so "looks finished" is not the bar.
"The checks pass" is the bar.

## The one rule

Nothing is done until `node checks/all.mjs` says `RESULT: all checks passed`.
Run it yourself before you say you are finished. A hook runs it too, and Vercel runs it
before every build, so a red version never goes live.

## How to change a rule

1. A new or changed legal rule starts as a case in `cases/rule-cases.json`, with the answer
   the law gives in `expect` and where it comes from in `source`.
2. Run the checks and watch the new case fail.
3. Change `src/domain/rules.ts` until every case passes.

## What you must not do

- Do not change an `expect` value or delete a case to make a check pass. If a case looks
  wrong, stop and ask the person. Only a new legal source can change a right answer.
- Do not edit `cases/retired.json` or a `source` entry yourself. Those record what the law
  says and what a person agreed to. Ask the person to make that change.
- Do not invent nutrient values, limits, dates or sources. If you do not know a rule, ask.
  A farm-specific rule needs the farmer's confirmation before it goes in.
- Do not weaken or remove a check, the hook, the pipeline or the check step in `vercel.json`
  to get to green.
- Do not put an API key or any other secret in a file. It belongs in Vercel's settings or
  in `.env.local`.
- Do not leave filler in `src/`: no unfinished markers, no sample text, no promises of
  features that are not there.

## Where things are

- `src/` is the dashboard. `src/domain/rules.ts` holds the legal rules, `src/domain/farm.ts`
  the fields and fertilizers. `api/read.ts` is the only server part.
- `cases/rule-cases.json` holds the legal cases and their answers; `cases/retired.json`
  lists cases that were removed and who agreed.
- `checks/` holds the checks. `checks/all.mjs` runs all of them: a self-test, the legal
  cases, a comparison with the last saved cases, the assistant and app tests, the slop scan
  and the secret scan.
- `.claude/settings.json` wires the hook. `.github/workflows/` holds the pipeline and the
  basic CI. `vercel.json` is the hosting setup.
- Before a pull request, run the `pre-pr-review` skill: the basic CI refuses a pull request
  without a passing `REVIEW.md`.
