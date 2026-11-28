// The legal rules for one admin job: recording fertilizer applications under the German
// Fertilizer Ordinance on an arable farm in Bavaria. Plain code, no AI: the same entry
// always gets the same answer. Every rule has tests in checks/rule-tests.mjs.
//
// Sources:
//   R1  Record within 2 days of each application. Bavarian agriculture office fact sheets.
//   R2  Max 170 kg total N per ha and calendar year from organic fertilizers, farm
//       average. LfL fertilizer ordinance fact sheet; Ansbach agriculture office fact sheet 2022.
//   R3  Closed periods for fertilizers with significant N:
//         arable: from harvest of the main crop to 31 January. Exception: winter
//         rapeseed and winter barley may get up to 60 kg total N and 30 kg ammonium N
//         per ha after harvest (Bamberg agriculture office fact sheet); we allow this until 1 October.
//         solid manure and compost: 1 December to 15 January.
//         phosphate fertilizers: 1 December to 15 January.
//       Bavaria has no red zones at the moment: the Bavarian red-zone designations were
//       repealed (LfL, October 2025), so the stricter red-zone rules are not applied.
//   R4  Nutrients = amount x official content (see farm.ts).
//   R5  A written fertilizer-needs calculation must exist before applying more than
//       50 kg N or 30 kg P2O5 per ha and year.
import type { Crop, Field, Product } from "./farm.ts";

export const RULES = {
  RECORD_WITHIN_DAYS: 2,
  ORGANIC_N_CAP_PER_HA: 170,
  AUTUMN_EXCEPTION_N_PER_HA: 60,
  AUTUMN_EXCEPTION_NH4_PER_HA: 30,
  AUTUMN_EXCEPTION_CROPS: ["winter-rapeseed", "winter-barley"],
  AUTUMN_EXCEPTION_UNTIL: "10-01", // month-day, inclusive
  NEEDS_CALC_N_PER_HA: 50,
  NEEDS_CALC_P2O5_PER_HA: 30,
} as const;

export type RuleId = "R1" | "R2" | "R3" | "R5" | "INPUT";
export type Level = "warn" | "block";
export type Status = "ok" | "warn" | "block";

export interface Finding {
  rule: RuleId;
  level: Level;
  message: string;
}

export interface Entry {
  fieldId: string;
  productId: string;
  amount: number;
  appliedDate: string;
  recordedDate: string;
}

export interface RecordLike {
  fieldId: string;
  productId: string;
  amount: number;
  appliedDate: string;
}

export interface Context {
  fields: Field[];
  products: Product[];
  crops: Crop[];
  records?: RecordLike[];
}

export interface Nutrients {
  nTotal: number;
  nh4: number;
  p2o5: number;
}

export interface CheckResult {
  status: Status;
  findings: Finding[];
  nTotal?: number;
  nh4?: number;
  p2o5?: number;
  nPerHa?: number;
  organicNPerHa?: number | null;
  fieldName?: string;
  fieldHa?: number;
}

const round1 = (x: number): number => Math.round(x * 10) / 10;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(text: unknown): text is string {
  if (typeof text !== "string" || !ISO.test(text)) return false;
  const [y, m, d] = text.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function utc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((utc(toIso) - utc(fromIso)) / 86400000);
}

export function addDays(iso: string, days: number): string {
  return new Date(utc(iso) + days * 86400000).toISOString().slice(0, 10);
}

const year = (iso: string): number => Number(iso.slice(0, 4));
const monthDay = (iso: string): string => iso.slice(5);

/** R4: nutrients in one application, in kg. Mineral fertilizers are entered in kg. */
export function nutrients(product: Product, amount: number): Nutrients {
  if (product.kind === "mineral") {
    return {
      nTotal: round1((amount * product.nPct) / 100),
      nh4: round1((amount * product.nh4Pct) / 100),
      p2o5: round1((amount * product.p2o5Pct) / 100),
    };
  }
  return {
    nTotal: round1(amount * product.nPerUnit),
    nh4: round1(amount * product.nh4PerUnit),
    p2o5: round1(amount * product.p2o5PerUnit),
  };
}

function inWindow(iso: string, start: string, end: string): boolean {
  // A window may wrap the new year, e.g. 12-01 to 01-15.
  const md = monthDay(iso);
  return start <= end ? md >= start && md <= end : md >= start || md <= end;
}

interface ClosedInput {
  field: Field;
  crop: Crop;
  product: Product;
  date: string;
  /** Includes this application. */
  nSinceHarvestPerHa: number;
  /** Includes this application. */
  nh4SinceHarvestPerHa: number;
}

/** R3: null when allowed, or the reason when the date is in a closed period. */
export function closedPeriod(input: ClosedInput): { rule: "R3"; message: string } | null {
  const { field, crop, product, date, nSinceHarvestPerHa, nh4SinceHarvestPerHa } = input;
  const unit = nutrients(product, 1);
  const hasN = unit.nTotal > 0;
  const hasP = unit.p2o5 > 0;

  if (product.kind === "solid-manure" && inWindow(date, "12-01", "01-15")) {
    return { rule: "R3", message: "Closed period for solid manure and compost: 1 December to 15 January." };
  }
  if (hasP && inWindow(date, "12-01", "01-15")) {
    return { rule: "R3", message: "Closed period for phosphate fertilizers: 1 December to 15 January." };
  }
  if (!hasN || crop.landUse !== "arable") return null;

  if (monthDay(date) <= "01-31") {
    return { rule: "R3", message: "Arable closed period: no nitrogen fertilizer until 31 January." };
  }
  if (field.lastHarvest && date >= field.lastHarvest && year(date) === year(field.lastHarvest)) {
    const exceptionCrop = (RULES.AUTUMN_EXCEPTION_CROPS as readonly string[]).includes(crop.id);
    const beforeCutoff = monthDay(date) <= RULES.AUTUMN_EXCEPTION_UNTIL;
    if (exceptionCrop && beforeCutoff) {
      if (
        nSinceHarvestPerHa <= RULES.AUTUMN_EXCEPTION_N_PER_HA &&
        nh4SinceHarvestPerHa <= RULES.AUTUMN_EXCEPTION_NH4_PER_HA
      ) {
        return null;
      }
      return {
        rule: "R3",
        message:
          `Autumn exception for ${crop.label.toLowerCase()} allows at most ` +
          `${RULES.AUTUMN_EXCEPTION_N_PER_HA} kg total N and ${RULES.AUTUMN_EXCEPTION_NH4_PER_HA} kg ammonium N per ha after harvest. ` +
          `This would make ${nSinceHarvestPerHa} kg total N and ${nh4SinceHarvestPerHa} kg ammonium N per ha.`,
      };
    }
    return {
      rule: "R3",
      message: `Arable closed period: the main crop was harvested on ${field.lastHarvest}; no nitrogen fertilizer until 31 January.`,
    };
  }
  return null;
}

/** Checks one entry against all rules. `records` are earlier saved entries. */
export function checkEntry(entry: Entry, ctx: Context): CheckResult {
  const { fields, products, crops, records = [] } = ctx;
  const findings: Finding[] = [];
  const block = (rule: RuleId, message: string) => findings.push({ rule, level: "block", message });
  const warn = (rule: RuleId, message: string) => findings.push({ rule, level: "warn", message });
  const done = (extra: Partial<CheckResult> = {}): CheckResult => ({
    status: findings.some((f) => f.level === "block") ? "block" : findings.length ? "warn" : "ok",
    findings,
    ...extra,
  });

  const field = fields.find((f) => f.id === entry.fieldId);
  if (!field) {
    block("INPUT", `Unknown field "${entry.fieldId}". Pick one of the farm's fields; the helper does not guess.`);
    return done();
  }
  const product = products.find((p) => p.id === entry.productId);
  if (!product) {
    block("INPUT", `Unknown fertilizer "${entry.productId}". Pick one from the list.`);
    return done();
  }
  const crop = crops.find((c) => c.id === field.crop);
  if (!crop) {
    block("INPUT", `Field ${field.name} has no crop set. Set the crop first.`);
    return done();
  }
  if (typeof entry.amount !== "number" || !Number.isFinite(entry.amount) || entry.amount <= 0) {
    block("INPUT", `The amount must be a number above 0, got: ${entry.amount}`);
    return done();
  }
  if (!isDate(entry.appliedDate) || !isDate(entry.recordedDate)) {
    block("INPUT", "Both dates must be real dates (YYYY-MM-DD).");
    return done();
  }
  if (entry.appliedDate > entry.recordedDate) {
    block("INPUT", "The application date is after the recording date. An application cannot be recorded before it happens.");
    return done();
  }

  const n = nutrients(product, entry.amount);
  const perHa = (kg: number) => round1(kg / field.ha);
  const nPerHa = perHa(n.nTotal);
  const known = (r: RecordLike) => products.find((p) => p.id === r.productId);

  // Earlier records on this field since the last harvest (for the autumn exception).
  const sinceHarvest = records.filter(
    (r) => r.fieldId === field.id && field.lastHarvest !== null && r.appliedDate >= field.lastHarvest && known(r),
  );
  let nSinceHarvest = n.nTotal;
  let nh4SinceHarvest = n.nh4;
  for (const r of sinceHarvest) {
    const nr = nutrients(known(r) as Product, r.amount);
    nSinceHarvest += nr.nTotal;
    nh4SinceHarvest += nr.nh4;
  }

  const closed = closedPeriod({
    field,
    crop,
    product,
    date: entry.appliedDate,
    nSinceHarvestPerHa: perHa(nSinceHarvest),
    nh4SinceHarvestPerHa: perHa(nh4SinceHarvest),
  });
  if (closed) block(closed.rule, closed.message);

  // Organic N on the whole farm this calendar year (for the 170 kg cap).
  const farmHa = fields.reduce((sum, f) => sum + f.ha, 0);
  let organicNPerHa: number | null = null;
  if (product.organic) {
    let organicThisYear = n.nTotal;
    for (const r of records) {
      const p = known(r);
      if (p && p.organic && year(r.appliedDate) === year(entry.appliedDate)) organicThisYear += nutrients(p, r.amount).nTotal;
    }
    organicNPerHa = round1(organicThisYear / farmHa);
    if (organicNPerHa > RULES.ORGANIC_N_CAP_PER_HA) {
      block(
        "R2",
        `Organic N would reach ${organicNPerHa} kg/ha on farm average in ${year(entry.appliedDate)}. ` +
          `The limit is ${RULES.ORGANIC_N_CAP_PER_HA} kg/ha.`,
      );
    }
  }

  const late = daysBetween(entry.appliedDate, entry.recordedDate);
  if (late > RULES.RECORD_WITHIN_DAYS) {
    warn("R1", `Recorded ${late} days after spreading. The law asks for at most ${RULES.RECORD_WITHIN_DAYS} days.`);
  }

  if (!field.needsCalcDone && (nPerHa > 0 || n.p2o5 > 0)) {
    warn(
      "R5",
      `Field ${field.name} has no fertilizer-needs calculation for this year. It is required before applying more than ` +
        `${RULES.NEEDS_CALC_N_PER_HA} kg N or ${RULES.NEEDS_CALC_P2O5_PER_HA} kg P2O5 per ha in a year.`,
    );
  }

  return done({
    nTotal: n.nTotal,
    nh4: n.nh4,
    p2o5: n.p2o5,
    nPerHa,
    organicNPerHa,
    fieldName: field.name,
    fieldHa: field.ha,
  });
}

export interface FieldTotals {
  count: number;
  last: string | null;
  nPerHa: number;
  p2o5PerHa: number;
  organicNPerHa: number;
}

/** Per-field totals for one calendar year. */
export function fieldTotals(field: Field, records: RecordLike[], products: Product[], forYear: number): FieldTotals {
  let nTotal = 0;
  let p2o5 = 0;
  let organicN = 0;
  let count = 0;
  let last: string | null = null;
  for (const r of records) {
    if (r.fieldId !== field.id || year(r.appliedDate) !== forYear) continue;
    const product = products.find((p) => p.id === r.productId);
    if (!product) continue;
    const n = nutrients(product, r.amount);
    count += 1;
    nTotal += n.nTotal;
    p2o5 += n.p2o5;
    if (product.organic) organicN += n.nTotal;
    if (!last || r.appliedDate > last) last = r.appliedDate;
  }
  return {
    count,
    last,
    nPerHa: round1(nTotal / field.ha),
    p2o5PerHa: round1(p2o5 / field.ha),
    organicNPerHa: round1(organicN / field.ha),
  };
}

export interface DayVerdict {
  date: string;
  status: Status;
  reason: string | null;
}

/**
 * The season strip: the verdict for every day of a year, for one field, fertilizer and amount,
 * given the records already saved. Recording is assumed on the same day.
 */
export function seasonVerdicts(
  fieldId: string,
  productId: string,
  amount: number,
  forYear: number,
  ctx: Context,
): DayVerdict[] {
  const days: DayVerdict[] = [];
  const probe = amount > 0 ? amount : 1;
  for (let iso = `${forYear}-01-01`; year(iso) === forYear; iso = addDays(iso, 1)) {
    const r = checkEntry({ fieldId, productId, amount: probe, appliedDate: iso, recordedDate: iso }, ctx);
    const blocking = r.findings.find((f) => f.level === "block");
    const warning = r.findings.find((f) => f.level === "warn");
    days.push({ date: iso, status: r.status, reason: (blocking ?? warning)?.message ?? null });
  }
  return days;
}
