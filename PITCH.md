# Pitch notes

**Team feierabend · Azoterra: say what you spread, get the legal record**

## The business

Christian's arable farm near Erlangen, Middle Franconia, Bavaria.

## The admin job

Every fertilizer spreading must be recorded under the German Fertilizer Ordinance, within
two days, mostly by hand in the evening. A missing or wrong entry can mean a fine. Many
farmers, especially older ones, will never use a chatbot or fill in a form on a phone.

## The helper

The farmer says what they did, or photographs the delivery note or bill. Azoterra turns that
into a draft record, asks back when the field or the day is missing, checks it against the
law, and saves nothing until the farmer says yes. It blocks closed periods and anything over
the 170 kg/ha organic nitrogen limit, warns when a record is late, reminds the farmer when
planned applications are due, and produces the official field record.

Live: https://field-records-mu.vercel.app

## How we know it works

- 15 legal cases in `cases/rule-cases.json`, each with the answer the law gives and its
  official source (LfL and Bavarian agriculture office fact sheets). These are legal
  answers, not answers the farm has confirmed yet.
- More tests for the note reader, the Claude photo and note reader, voice and app install.
- The checks run on every edit (Claude Code hook), on every push (GitHub pipeline) and
  before every Vercel deploy, so a wrong version never goes live. A legal answer cannot be
  changed without a new source, and a case cannot be deleted without someone agreeing.
- Broken on purpose: we changed one expected answer from 78 to 79 kg N. The checks flagged
  it as `WRONG` and as `MOVED` (changed without a new source).
- Green pipeline run: https://github.com/justinspv24/field-records/actions/runs/46167195917

## What it does not do yet

- The fields are simulated: names, sizes and harvest dates are ours until Christian
  confirms his real fields.
- No pesticide (plant protection) records yet. They have the same documentation duty and
  are the next step.
- Records live in the browser on one device and are not shared between devices.
- The cases come from legal sources; none is confirmed by the farmer yet.
