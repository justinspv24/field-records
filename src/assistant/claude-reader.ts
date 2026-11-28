// Reads notes and photos (bills, delivery notes, handwritten records) with Claude,
// through the dashboard's own server (api/read.ts), which holds the API key.
//
// Claude only proposes a draft. This file keeps only the parts of its answer that fit the
// farm: a field and a fertilizer from the farm's own lists, a positive amount, a real date.
// Amounts are converted with the same code as the built-in reader. Then the legal rules
// decide, and the farmer confirms before anything is saved.
//
// Without a connection, or when the server has no Claude API key, notes go to the
// built-in reader (parser.ts), so the app keeps working in a field with no signal.
import { isDate } from "../domain/rules.ts";
import type { NoteParser } from "./adapters.ts";
import { parseNote, toProductUnit, type Draft, type Missing, type ParseContext, type ParseResult, type Unit } from "./parser.ts";

const ENDPOINT = "/api/read";
const UNITS: Unit[] = ["kg", "dt", "t", "m3"];
const MAX_ITEMS = 4;
const MAX_TEXT = 300;
/** Longest side of a photo sent to Claude, in pixels: sharp enough for a printed bill. */
const PHOTO_SIDE = 2000;

export type ReaderProblem = "offline" | "not-set-up" | "refused" | "busy" | "failed" | "bad-photo";

export class ReaderError extends Error {
  problem: ReaderProblem;
  constructor(problem: ReaderProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

export interface Reading extends ParseResult {
  /** One sentence on what was read, for example what the photo shows. */
  summary: string;
}

const texts = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === "string" && x.trim() !== "")
        .map((x) => x.trim().slice(0, MAX_TEXT))
        .slice(0, MAX_ITEMS)
    : [];

/**
 * Turns Claude's answer into a draft, keeping only what fits the farm.
 * Throws when the answer cannot be used at all, so the caller can fall back.
 */
export function toReading(reply: unknown, ctx: ParseContext, previous: Draft, kind: "note" | "photo"): Reading {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) {
    throw new ReaderError("failed", "Claude's answer could not be used.");
  }
  const r = reply as Record<string, unknown>;
  const draft: Draft = { ...previous };
  const questions = texts(r.questions);
  const assumptions = texts(r.assumptions);

  const field = ctx.fields.find((f) => f.id === r.fieldId);
  if (field) draft.fieldId = field.id;
  const named = ctx.products.find((p) => p.id === r.productId);
  if (named) draft.productId = named.id;

  const q = r.quantity;
  if (typeof q === "object" && q !== null) {
    const { value, unit: rawUnit } = q as { value?: unknown; unit?: unknown };
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      const unit = UNITS.find((u) => u === rawUnit) ?? null;
      const product = ctx.products.find((p) => p.id === draft.productId);
      if (product) {
        const converted = toProductUnit(value, unit, product);
        if (converted.amount !== undefined) draft.amount = converted.amount;
        else delete draft.amount;
        if (converted.note) assumptions.push(converted.note);
        if (converted.question) questions.push(converted.question);
      } else {
        // Kept until the fertilizer is known, as the built-in reader does.
        draft.amount = value;
      }
    }
  }

  if (isDate(r.appliedDate)) draft.appliedDate = r.appliedDate;
  let dayGuessed = false;
  if (!draft.appliedDate && kind === "note") {
    draft.appliedDate = ctx.today;
    dayGuessed = true;
    assumptions.push("No day was mentioned, so today is used.");
  }

  if (kind === "photo") {
    // A bill names neither the field nor the day it was spread: ask for both.
    const askField = !draft.fieldId && !questions.some((x) => /which field/i.test(x));
    const askDay = !draft.appliedDate;
    if (askField && askDay) questions.push("Which field did it go on, and on which day was it spread?");
    else if (askField) questions.push("Which field did it go on?");
    else if (askDay) questions.push("On which day was it spread?");
  }

  const missing: Missing[] = [];
  if (!draft.fieldId) missing.push("field");
  if (!draft.productId) missing.push("product");
  if (draft.amount === undefined) missing.push("amount");

  const summary = typeof r.summary === "string" ? r.summary.trim().slice(0, 400) : "";
  const plan = r.plan === true || (draft.appliedDate ?? "") > ctx.today;
  return { draft, missing, plan, questions, assumptions, summary, dayGuessed };
}

// ---------- talking to the server ----------

let notSetUp = false;

const NOT_SET_UP = "Reading with Claude is not set up on this server.";

function payload(kind: "note" | "photo", notes: string[], ctx: ParseContext, previous: Draft, image?: { mediaType: string; data: string }) {
  return {
    kind,
    notes,
    image,
    today: ctx.today,
    fields: ctx.fields.map(({ id, name }) => ({ id, name })),
    products: ctx.products.map(({ id, label, unit }) => ({ id, label, unit })),
    previous,
  };
}

async function ask(body: object, timeoutMs: number): Promise<unknown> {
  if (notSetUp) throw new ReaderError("not-set-up", NOT_SET_UP);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ReaderError("offline", "There is no connection to Claude.");
  }
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") throw new ReaderError("failed", "Claude took too long to answer.");
    throw new ReaderError("offline", "Claude could not be reached. Check the connection.");
  }
  const data = (await response.json().catch(() => null)) as { reply?: unknown; error?: string } | null;
  if (response.ok && data && "reply" in data) return data.reply;

  const code = data?.error;
  if (response.status === 404 || code === "not-configured") {
    notSetUp = true;
    throw new ReaderError("not-set-up", NOT_SET_UP);
  }
  if (code === "key-refused") {
    notSetUp = true;
    throw new ReaderError("not-set-up", "The server's Claude API key was refused.");
  }
  if (code === "refused") throw new ReaderError("refused", "Claude declined to read this.");
  if (code === "busy") throw new ReaderError("busy", "Claude is busy right now.");
  throw new ReaderError("failed", "Claude could not read it this time.");
}

/** Shrinks a photo to a JPEG Claude reads well and the server accepts, as base64. */
async function photoAsJpeg(file: Blob): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ReaderError("bad-photo", "This photo could not be opened.");
  }
  const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext("2d");
  if (!g) throw new ReaderError("bad-photo", "This photo could not be opened.");
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!jpeg) throw new ReaderError("bad-photo", "This photo could not be opened.");
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Reads a photo of a bill, delivery note or handwritten record. Throws a ReaderError when it cannot. */
export async function readPhoto(file: Blob, ctx: ParseContext, previous: Draft = {}, earlier: string[] = []): Promise<Reading> {
  if (notSetUp) throw new ReaderError("not-set-up", NOT_SET_UP);
  const data = await photoAsJpeg(file);
  const reply = await ask(payload("photo", earlier, ctx, previous, { mediaType: "image/jpeg", data }), 65_000);
  return toReading(reply, ctx, previous, "photo");
}

/** The assistant's note reader: Claude when it can be reached, the built-in reader when not. */
export const claudeParser: NoteParser = {
  get name() {
    return notSetUp ? "Built-in rule parser (Claude is not set up on this server)" : "Claude, or the built-in rule parser without a connection";
  },
  async parse(text: string, ctx: ParseContext, previous: Draft, earlier: string[] = []): Promise<ParseResult> {
    try {
      const reply = await ask(payload("note", [...earlier, text], ctx, previous), 45_000);
      return toReading(reply, ctx, previous, "note");
    } catch (error) {
      const result = parseNote(text, ctx, previous);
      if (!(error instanceof ReaderError) || error.problem !== "not-set-up") {
        const why = error instanceof ReaderError ? error.message : "Claude could not read it.";
        result.assumptions.push(`${why} The built-in reader read this note.`);
      }
      return result;
    }
  },
};
