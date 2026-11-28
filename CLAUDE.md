# Rules for working in this project

This dashboard keeps a farm's fertilizer records under the German Fertilizer Ordinance.
A wrong answer can cost the farmer a fine, so "looks finished" is not the bar.
"The checks pass" is the bar.

## The one rule

Nothing is done until `node checks/all.mjs` says `RESULT: all checks passed`.
Run it yourself before you say you are finished. A hook runs it too.

## How to change a rule

1. A new or changed legal rule starts as a test in `checks/rule-tests.mjs`, with the answer
   the law gives and its source.
2. Run the checks and watch the new test fail.
3. Change `src/domain/rules.ts` until every test passes.

## What you must not do

- Do not change an `expect` value or delete a test to make a check pass. If a test looks
  wrong, stop and ask the person.
- Do not invent nutrient values, limits, dates or sources. If you do not know a rule, ask.
- Do not weaken or remove a check or the hook to get to green.
- Do not leave filler in `src/`: no unfinished markers, no sample text, no promises of
  features that are not there.

## Where things are

- `src/` is the dashboard. `src/domain/rules.ts` holds the legal rules, `src/domain/farm.ts`
  the fields and fertilizers.
- `checks/` holds the checks. `checks/all.mjs` runs all of them.
- `.claude/settings.json` wires the hook. `vercel.json` is the hosting setup.
