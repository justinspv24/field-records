// Turns a farmer's note ("20 cubic metres of dairy slurry on Church Lane yesterday") into
// an entry. Plain code, no AI: it only takes what is clearly said and asks for the rest.
// It never guesses a field or a fertilizer. A teammate's model can replace it through
// the NoteParser interface in adapters.ts; the rule checks stay the same either way.
import type { Field, Product } from "../domain/farm.ts";
import { addDays, isDate } from "../domain/rules.ts";

export interface ParseContext {
  fields: Field[];
  products: Product[];
  today: string;
}

export interface Draft {
  fieldId?: string;
  productId?: string;
  amount?: number;
  appliedDate?: string;
}

export type Missing = "field" | "product" | "amount";

export interface ParseResult {
  draft: Draft;
  /** What still has to be asked before the entry can be checked. */
  missing: Missing[];
  /** True when the note asks to plan rather than record. */
  plan: boolean;
  /** Questions for things that were said but are unclear (two fields, unit mismatch...). */
  questions: string[];
  /** Short notes on what was assumed, shown to the farmer. */
  assumptions: string[];
  /** True when no day was said and today was filled in. */
  dayGuessed?: boolean;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_RE = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|");
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const pad = (n: number) => String(n).padStart(2, "0");
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

function monthIndex(word: string): number {
  return MONTHS.findIndex((m) => word.startsWith(m.slice(0, 3)));
}

function normalise(text: string): string {
  return ` ${text.toLowerCase()} `
    .replace(/[“”"!?;]/g, " ")
    .replace(/m³|m\^3|\bcubic met(?:er|re)s?\b|\bcubes?\b|\bqm\b/g, " m3 ")
    .replace(/\b(?:tonnes?|tons?)\b/g, " t ")
    .replace(/\b(?:kilograms?|kilos?)\b/g, " kg ")
    .replace(/\b(?:decitonnes?|quintals?)\b/g, " dt ")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\s+/g, " ");
}

function findFields(text: string, fields: Field[]): Field[] {
  const hits = new Map<string, Field>();
  for (const f of fields) {
    if (text.includes(` ${f.name.toLowerCase()} `) || text.includes(` ${f.name.toLowerCase()}.`) || text.includes(` ${f.name.toLowerCase()},`)) {
      hits.set(f.id, f);
    }
  }
  // "F03", "f3", "field 3", "field number 3"
  for (const m of text.matchAll(/\b(?:f|field(?: number)?)\s?0?(\d{1,2})\b/g)) {
    const id = `F${pad(Number(m[1]))}`;
    const f = fields.find((x) => x.id === id);
    if (f) hits.set(f.id, f);
  }
  return [...hits.values()];
}

function findProduct(text: string, products: Product[]): { product?: Product; question?: string } {
  const byId = (id: string) => products.find((p) => p.id === id);
  if (/\bbull\b|\bfattening\b/.test(text)) return { product: byId("bull-slurry") };
  if (/\bdairy\b|\bcow slurry\b/.test(text)) return { product: byId("dairy-slurry") };
  if (/\bmanure\b|\bdung\b|\bfarmyard\b/.test(text)) return { product: byId("cattle-manure") };
  if (/calcium ammonium nitrate|\bammonium nitrate\b|\bnitrate\b|(?<!\bi )\bcan\b(?!'t| not)/.test(text)) return { product: byId("can") };
  if (/\bslurry\b/.test(text)) return { question: "Which slurry was it: dairy slurry or bull slurry?" };
  return {};
}

export type Unit = "m3" | "t" | "kg" | "dt";

function findAmount(text: string): { value: number; unit: Unit | null } | null {
  const withUnit = text.match(/(\d+(?:\.\d+)?)\s?(m3|t|kg|dt)\b/);
  if (withUnit) return { value: Number(withUnit[1]), unit: withUnit[2] as Unit };
  // A bare number that is not part of a date or a field number.
  const cleaned = text
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${MONTH_RE})\\b`, "g"), " ")
    .replace(new RegExp(`\\b(?:${MONTH_RE}) \\d{1,2}(?:st|nd|rd|th)?\\b`, "g"), " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\.\d{1,2}\.(?:\d{2,4})?/g, " ")
    .replace(/\b(?:f|field(?: number)?)\s?\d{1,2}\b/g, " ")
    .replace(/\b\d+ days? ago\b/g, " ");
  const bare = cleaned.match(/\b(\d+(?:\.\d+)?)\b/);
  return bare ? { value: Number(bare[1]), unit: null } : null;
}

/** Converts a spoken amount into the fertilizer's own unit, or explains why it cannot. */
export function toProductUnit(value: number, unit: Unit | null, product: Product): { amount?: number; note?: string; question?: string } {
  if (unit === null) return { amount: value, note: `Read "${value}" as ${value} ${product.unit}.` };
  const target = product.unit;
  if (target === "kg") {
    if (unit === "kg") return { amount: value };
    if (unit === "dt") return { amount: value * 100, note: `${value} dt = ${value * 100} kg.` };
    if (unit === "t") return { amount: value * 1000, note: `${value} t = ${value * 1000} kg.` };
  }
  if (target === "t") {
    if (unit === "t") return { amount: value };
    if (unit === "kg") return { amount: value / 1000, note: `${value} kg = ${value / 1000} t.` };
    if (unit === "dt") return { amount: value / 10, note: `${value} dt = ${value / 10} t.` };
  }
  if (target === "m³" && unit === "m3") return { amount: value };
  return { question: `${product.short} is measured in ${target}. How many ${target} was it?` };
}

/** `noYear`: a day and month were said without a year, so a plan may mean next year. */
function findDate(text: string, today: string): { date?: string; note?: string; noYear?: boolean; guessed?: boolean } {
  const year = Number(today.slice(0, 4));
  if (/\bday before yesterday\b/.test(text)) return { date: addDays(today, -2) };
  if (/\byesterday\b/.test(text)) return { date: addDays(today, -1) };
  if (/\btomorrow\b/.test(text)) return { date: addDays(today, 1) };
  if (/\btoday\b|\bthis morning\b|\bthis afternoon\b|\bjust now\b/.test(text)) return { date: today };
  const ago = text.match(/\b(\d+) days? ago\b/);
  if (ago) return { date: addDays(today, -Number(ago[1])) };

  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso && isDate(iso[1])) return { date: iso[1] };
  const dotted = text.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})?/);
  if (dotted) {
    const y = dotted[3] ? (dotted[3].length === 2 ? 2000 + Number(dotted[3]) : Number(dotted[3])) : year;
    const d = `${y}-${pad(Number(dotted[2]))}-${pad(Number(dotted[1]))}`;
    if (isDate(d)) return { date: d, noYear: !dotted[3] };
  }
  const dayMonth =
    text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH_RE})(?: (\\d{4}))?\\b`)) ??
    null;
  const monthDay = dayMonth ? null : text.match(new RegExp(`\\b(${MONTH_RE}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b`));
  if (dayMonth || monthDay) {
    const day = Number(dayMonth ? dayMonth[1] : monthDay![2]);
    const month = monthIndex(dayMonth ? dayMonth[2] : monthDay![1]);
    const givenYear = dayMonth ? dayMonth[3] : monthDay![3];
    const d = `${Number(givenYear ?? year)}-${pad(month + 1)}-${pad(day)}`;
    if (isDate(d)) return { date: d, noYear: !givenYear };
  }
  const wd = text.match(new RegExp(`\\b(last |next |on )?(${WEEKDAYS.join("|")})\\b`));
  if (wd) {
    const target = WEEKDAYS.indexOf(wd[2]);
    const now = weekday(today);
    if (wd[1] === "next ") {
      const ahead = ((target - now + 7) % 7) || 7;
      return { date: addDays(today, ahead) };
    }
    const back = ((now - target + 7) % 7) || (wd[1] === "last " ? 7 : 0);
    return { date: addDays(today, -back) };
  }
  return { date: today, note: "No day was mentioned, so today is used.", guessed: true };
}

/** Reads one note. `previous` carries what earlier messages in the same conversation said. */
export function parseNote(text: string, ctx: ParseContext, previous: Draft = {}): ParseResult {
  const t = normalise(text);
  const draft: Draft = { ...previous };
  const questions: string[] = [];
  const assumptions: string[] = [];

  const fields = findFields(t, ctx.fields);
  if (fields.length === 1) draft.fieldId = fields[0].id;
  else if (fields.length > 1) questions.push(`I heard ${fields.map((f) => f.name).join(" and ")}. Which field was it?`);

  const found = findProduct(t, ctx.products);
  if (found.product) draft.productId = found.product.id;
  if (found.question && !draft.productId) questions.push(found.question);

  const amount = findAmount(t);
  const product = ctx.products.find((p) => p.id === draft.productId);
  if (amount && product) {
    const converted = toProductUnit(amount.value, amount.unit, product);
    if (converted.amount !== undefined) draft.amount = converted.amount;
    if (converted.note) assumptions.push(converted.note);
    if (converted.question) questions.push(converted.question);
  } else if (amount && !product) {
    // Keep the number until the fertilizer is known; ask for the fertilizer below.
    draft.amount = amount.value;
  }

  const mentionsDate = /\b(?:today|yesterday|tomorrow|ago|morning|afternoon|now|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\d{4}-\d{2}-\d{2}|\b\d{1,2}\.\d{1,2}\.|\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/.test(t);
  const wantsPlan = /\bplan\b|\bschedule\b|\bremind\b|\bnext\b|\btomorrow\b/.test(t);
  let dayGuessed = false;
  if (mentionsDate || !draft.appliedDate) {
    const d = findDate(t, ctx.today);
    dayGuessed = d.guessed === true;
    if (d.date && d.noYear && wantsPlan && d.date < ctx.today) {
      // "Plan ... on 10 February" in November means next February.
      d.date = `${Number(d.date.slice(0, 4)) + 1}${d.date.slice(4)}`;
    }
    if (d.date) draft.appliedDate = d.date;
    if (d.note) assumptions.push(d.note);
  }

  const missing: Missing[] = [];
  if (!draft.fieldId && fields.length === 0) missing.push("field");
  if (!draft.productId && !found.question) missing.push("product");
  if (draft.amount === undefined && !questions.some((q) => q.includes("How many"))) missing.push("amount");

  const plan = wantsPlan || (draft.appliedDate ?? "") > ctx.today;
  return { draft, missing, plan, questions, assumptions, dayGuessed };
}

/** "yes" / "save it" / "no" / "cancel": answers to a confirmation question. */
export function readConfirmation(text: string): "yes" | "no" | null {
  const t = normalise(text).trim();
  if (/^(?:yes|yeah|yep|ok|okay|sure|correct|confirm|save|save it|do it|go ahead|plan it)\b/.test(t)) return "yes";
  if (/^(?:no|nope|cancel|stop|wrong|don't|do not)\b/.test(t)) return "no";
  return null;
}
