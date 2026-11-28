// The dashboard's only server part: reads a farmer's note, or a photo of a bill, delivery
// note or handwritten record, with Claude and returns what it says as a draft record.
//
// It never saves anything and never decides what is allowed. The browser checks every
// draft against the legal rules in src/domain/rules.ts and the farmer confirms before a
// record is saved (src/assistant/claude-reader.ts, src/components/Assistant.tsx).
//
// The Claude API key comes from the ANTHROPIC_API_KEY environment variable (Vercel:
// Project Settings > Environment Variables; on a laptop: .env.local). It is never sent to
// the browser. Without it this endpoint answers 503 and the dashboard keeps working with
// its built-in note reader.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

/** Vercel refuses request bodies over 4.5 MB; the browser shrinks photos well below this. */
const MAX_BODY = 4_000_000;
const MAX_NOTE = 1000;
const MAX_NOTES = 12;
const UNITS = ["kg", "dt", "t", "m3"] as const;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface ReadRequest {
  kind: "note" | "photo";
  /** The farmer's messages about this one record, oldest first. */
  notes: string[];
  image?: { mediaType: (typeof IMAGE_TYPES)[number]; data: string };
  today: string;
  fields: { id: string; name: string }[];
  products: { id: string; label: string; unit: string }[];
  /** What the dashboard already understood from earlier messages. */
  previous: { fieldId?: string; productId?: string; amount?: number; appliedDate?: string };
}

export class ReadError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------- checking what the browser sent ----------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const shortText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isIsoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Returns the request, or a sentence saying what is wrong with it. */
export function checkRequest(body: unknown): ReadRequest | string {
  if (!isObject(body)) return "The body must be a JSON object.";
  const { kind, notes = [], image, today, fields, products, previous = {} } = body;
  if (kind !== "note" && kind !== "photo") return 'kind must be "note" or "photo".';
  if (!isIsoDate(today)) return "today must be a date, YYYY-MM-DD.";

  if (!Array.isArray(notes) || notes.length > MAX_NOTES || !notes.every((n) => shortText(n, MAX_NOTE))) {
    return `notes must be up to ${MAX_NOTES} texts of up to ${MAX_NOTE} characters.`;
  }
  if (kind === "note" && notes.length === 0) return "A note needs at least one message.";

  let photo: ReadRequest["image"];
  if (kind === "photo") {
    if (!isObject(image)) return "A photo request needs an image.";
    const mediaType = IMAGE_TYPES.find((t) => t === image.mediaType);
    if (!mediaType) return `image.mediaType must be one of ${IMAGE_TYPES.join(", ")}.`;
    if (typeof image.data !== "string" || image.data.length === 0 || image.data.length > MAX_BODY || !/^[A-Za-z0-9+/]+=*$/.test(image.data)) {
      return "image.data must be the photo as base64.";
    }
    photo = { mediaType, data: image.data };
  }

  if (!Array.isArray(fields) || fields.length === 0 || fields.length > 100) return "fields must list the farm's fields.";
  const cleanFields: ReadRequest["fields"] = [];
  for (const f of fields) {
    if (!isObject(f) || !shortText(f.id, 12) || !/^[A-Za-z0-9-]+$/.test(f.id) || !shortText(f.name, 80)) return "Each field needs an id and a name.";
    cleanFields.push({ id: f.id, name: f.name });
  }
  if (!Array.isArray(products) || products.length === 0 || products.length > 30) return "products must list the farm's fertilizers.";
  const cleanProducts: ReadRequest["products"] = [];
  for (const p of products) {
    if (!isObject(p) || !shortText(p.id, 40) || !/^[a-z0-9-]+$/.test(p.id) || !shortText(p.label, 120) || !shortText(p.unit, 4)) {
      return "Each fertilizer needs an id, a label and a unit.";
    }
    cleanProducts.push({ id: p.id, label: p.label, unit: p.unit });
  }

  if (!isObject(previous)) return "previous must be an object.";
  const prev: ReadRequest["previous"] = {};
  if (shortText(previous.fieldId, 12)) prev.fieldId = previous.fieldId;
  if (shortText(previous.productId, 40)) prev.productId = previous.productId;
  if (typeof previous.amount === "number" && Number.isFinite(previous.amount)) prev.amount = previous.amount;
  if (isIsoDate(previous.appliedDate)) prev.appliedDate = previous.appliedDate;

  return { kind, notes: notes as string[], image: photo, today, fields: cleanFields, products: cleanProducts, previous: prev };
}

// ---------- what Claude is asked ----------

/** The answer's shape. Field and fertilizer ids are limited to the farm's own. */
export function replySchema(fieldIds: string[], productIds: string[]) {
  const orNull = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "fieldId", "productId", "quantity", "appliedDate", "plan", "questions", "assumptions"],
    properties: {
      summary: { type: "string" },
      fieldId: orNull({ type: "string", enum: fieldIds }),
      productId: orNull({ type: "string", enum: productIds }),
      quantity: orNull({
        type: "object",
        additionalProperties: false,
        required: ["value", "unit"],
        properties: { value: { type: "number" }, unit: orNull({ type: "string", enum: [...UNITS] }) },
      }),
      appliedDate: orNull({ type: "string", format: "date" }),
      plan: { type: "boolean" },
      questions: { type: "array", items: { type: "string" } },
      assumptions: { type: "array", items: { type: "string" } },
    },
  };
}

export function systemPrompt(req: Pick<ReadRequest, "fields" | "products">): string {
  const fields = req.fields.map((f) => `${f.id}: ${f.name}`).join("\n");
  const products = req.products.map((p) => `${p.id}: ${p.label}, recorded in ${p.unit}`).join("\n");
  return `You turn a farmer's notes, and photos of fertilizer bills, delivery notes or handwritten records, into one fertilizer record for a farm in Bavaria, Germany.

You only report what the farmer said or what the document shows. You never decide whether an application is allowed: the app checks every record against the Fertilizer Ordinance itself, and the farmer confirms before anything is saved. A wrong guess can cost the farmer a fine, so when something is unclear, leave it out (null) and ask.

The farm's fields (id: name):
${fields}

The farm's fertilizers (id: name, unit):
${products}

What each part of your answer means:

summary: one short plain sentence of what matters for the record, with numbers and units as written. For a photo, start with what kind of document it is (bill, delivery note, handwritten record) and its date if one is shown, then the products and amounts on it. If the photo is not about fertilizer, say what it shows instead.

fieldId: only if the farmer or the document names one of the farm's fields, by its name or its number ("field 3", "F03"). A name that only resembles a field is not enough. If two fields are named, null, and ask which one.

productId: only if it is clearly one of the farm's fertilizers. German names: Kalkammonsalpeter or KAS is calcium ammonium nitrate; Milchviehgülle is dairy slurry; Bullengülle or Mastbullengülle is fattening bull slurry; Stallmist or Rindermist is cattle manure. If only "slurry", "Gülle" or "Rindergülle" is said, null, and ask whether it was dairy slurry or bull slurry. If the document gives a nitrogen content that differs from the farm's product, or it is another fertilizer (urea, NPK, ...), null, and say in questions that this fertilizer is not on the farm's list.

quantity: how much, as a number and the unit it was given in: kg, dt, t or m3; unit null for a bare number. Convert anything else to one of those yourself and say so in assumptions: bags times bag weight (40 bags of 50 kg is 2000 kg), litres to m3 (1000 l is 1 m3), Doppelzentner is dt. "2,5" is 2.5. Do not convert between those four units; the app does that. On a bill or delivery note this is the quantity delivered, so add the assumption: "The amount is what the bill shows. If only part of it went on one field, say how much."

appliedDate: the day it was spread, YYYY-MM-DD. Work out "yesterday", "last Monday", "15.4." and dates without a year from today's date, which the message gives. A date without a year that has already passed this year means next year only when the farmer is planning. The invoice or delivery date on a bill is not the day it was spread: never use it here. null if no spreading day is given.

plan: true only when the farmer wants to plan a future application rather than record one that was done.

questions: short questions about things that were said or shown but are unclear: two fields, which slurry, a fertilizer not on the list, a unit that does not fit, handwriting you cannot read. Do not ask about things that were simply not mentioned; the app asks for those itself.

assumptions: a short note for every reading or conversion you made that the farmer should check, such as "Read the handwriting as Church Lane." or "40 bags of 50 kg = 2000 kg."

The farmer may send several messages about one record; later messages correct earlier ones, so answer with the record as it stands after all of them. If a photo shows several applications or products, take only the first line and add the assumption "The photo shows several lines; this is the first one. Send the others one at a time."

Write summary, questions and assumptions in plain English for a farmer.`;
}

function knownSoFar(req: ReadRequest): string {
  const p = req.previous;
  const known = [
    p.fieldId && `field ${p.fieldId}`,
    p.productId && `fertilizer ${p.productId}`,
    p.amount !== undefined && `amount ${p.amount} in that fertilizer's unit`,
    p.appliedDate && `day ${p.appliedDate}`,
  ].filter(Boolean);
  return known.length ? known.join(", ") : "nothing yet";
}

export function userContent(req: ReadRequest): Anthropic.Beta.BetaContentBlockParam[] {
  const weekday = DAYS[new Date(`${req.today}T00:00:00Z`).getUTCDay()];
  const lines = [`Today is ${weekday}, ${req.today}.`, `Already understood from earlier messages: ${knownSoFar(req)}.`];
  if (req.notes.length) {
    lines.push("The farmer's messages about this record, oldest first:", ...req.notes.map((n, i) => `${i + 1}. ${n}`));
  }
  if (req.kind === "note" || !req.image) return [{ type: "text", text: lines.join("\n") }];
  lines.push("The photo above is one the farmer took for the fertilizer records. Read it.");
  return [
    { type: "image", source: { type: "base64", media_type: req.image.mediaType, data: req.image.data } },
    { type: "text", text: lines.join("\n") },
  ];
}

/** Asks Claude and returns its answer as parsed JSON (checked again in the browser). */
export async function askClaude(req: ReadRequest, apiKey: string): Promise<unknown> {
  const client = new Anthropic({ apiKey, timeout: 50_000, maxRetries: 1 });
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // If a safety check declines the request, the API retries it on its default fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: {
      // Notes are short and the farmer is waiting; photos get more care.
      effort: req.kind === "photo" ? "medium" : "low",
      format: { type: "json_schema", schema: replySchema(req.fields.map((f) => f.id), req.products.map((p) => p.id)) },
    },
    system: [{ type: "text", text: systemPrompt(req), cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: userContent(req) }],
  });
  if (response.stop_reason === "refusal") throw new ReadError(422, "refused", "Claude declined to read this.");
  if (response.stop_reason === "max_tokens") throw new ReadError(502, "cut-off", "Claude's answer was cut off.");
  const block = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text");
  if (!block) throw new ReadError(502, "no-answer", "Claude gave no answer.");
  try {
    return JSON.parse(block.text);
  } catch {
    throw new ReadError(502, "bad-answer", "Claude's answer was not JSON.");
  }
}

// ---------- the endpoint ----------

function reply(status: number, body: object, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

/** Browsers send Origin on every POST; only the dashboard's own pages may use this. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export type Read = (req: ReadRequest, apiKey: string) => Promise<unknown>;

export function makeHandler(read: Read = askClaude, apiKey: () => string | undefined = () => process.env.ANTHROPIC_API_KEY) {
  return async function handle(request: Request): Promise<Response> {
    if (request.method !== "POST") return reply(405, { error: "method", message: "Use POST." }, { Allow: "POST" });
    if (!sameOrigin(request)) return reply(403, { error: "origin", message: "Only the dashboard itself can use this." });
    const key = apiKey()?.trim();
    if (!key) return reply(503, { error: "not-configured", message: "ANTHROPIC_API_KEY is not set on the server." });

    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, { error: "too-large", message: "The request is too large." });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(400, { error: "bad-request", message: "The body is not JSON." });
    }
    const checked = checkRequest(body);
    if (typeof checked === "string") return reply(400, { error: "bad-request", message: checked });

    try {
      return reply(200, { reply: await read(checked, key) });
    } catch (error) {
      if (error instanceof ReadError) return reply(error.status, { error: error.code, message: error.message });
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        console.error("Claude refused the API key:", error.message);
        return reply(503, { error: "key-refused", message: "The server's Claude API key was refused." });
      }
      if (error instanceof Anthropic.RateLimitError) return reply(429, { error: "busy", message: "Claude is busy. Try again in a minute." });
      if (error instanceof Anthropic.APIConnectionTimeoutError) return reply(504, { error: "timeout", message: "Claude took too long." });
      if (error instanceof Anthropic.APIError) {
        console.error("Claude API error:", error.status, error.message);
        return reply(502, { error: "claude-error", message: "Claude could not be reached." });
      }
      console.error("Reading failed:", error);
      return reply(500, { error: "failed", message: "Reading failed." });
    }
  };
}

export default { fetch: makeHandler() };
