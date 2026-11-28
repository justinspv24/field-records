// The inspection-ready fertilizer record as CSV: one row per application with what the
// record must contain (field, size, date, fertilizer, amount, total N, ammonium N,
// phosphate), then one summary row per field for the year.
import { CROPS, FARM, PRODUCTS, type Field } from "./farm.ts";
import { fieldTotals, nutrients } from "./rules.ts";
import type { SavedRecord } from "../state/store.ts";

const cell = (value: unknown): string => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const dec = (x: number): string => String(Math.round(x * 10) / 10);

export function recordsForYear(records: SavedRecord[], forYear: number): SavedRecord[] {
  return records
    .filter((r) => r.appliedDate.startsWith(String(forYear)))
    .sort((a, b) => a.appliedDate.localeCompare(b.appliedDate) || a.fieldId.localeCompare(b.fieldId));
}

export function buildCsv(fields: Field[], records: SavedRecord[], forYear: number): string {
  const lines: string[] = [];
  const row = (...cells: unknown[]) => lines.push(cells.map(cell).join(","));
  const cropLabel = (f: Field) => CROPS.find((c) => c.id === f.crop)?.label ?? "";

  row(`Fertilizer records ${forYear}`, FARM.name, FARM.place);
  row();
  row(
    "Field ID", "Field", "Size (ha)", "Crop", "Spread on", "Recorded on", "Fertilizer", "Amount", "Unit",
    "Total N (kg)", "Total N (kg/ha)", "Ammonium N (kg/ha)", "P2O5 (kg/ha)", "Entered via", "Warnings",
  );
  for (const r of recordsForYear(records, forYear)) {
    const f = fields.find((x) => x.id === r.fieldId);
    const p = PRODUCTS.find((x) => x.id === r.productId);
    if (!f || !p) continue;
    const n = nutrients(p, r.amount);
    row(
      f.id, f.name, dec(f.ha), cropLabel(f), r.appliedDate, r.recordedDate, p.label, dec(r.amount), p.unit,
      dec(n.nTotal), dec(n.nTotal / f.ha), dec(n.nh4 / f.ha), dec(n.p2o5 / f.ha), r.source, r.warnings.join(" | "),
    );
  }
  row();
  row(`Totals per field ${forYear}`);
  row("Field ID", "Field", "Size (ha)", "Crop", "Applications", "Total N (kg/ha)", "Organic N (kg/ha)", "P2O5 (kg/ha)");
  for (const f of fields) {
    const t = fieldTotals(f, records, PRODUCTS, forYear);
    row(f.id, f.name, dec(f.ha), cropLabel(f), t.count, dec(t.nPerHa), dec(t.organicNPerHa), dec(t.p2o5PerHa));
  }
  return "﻿" + lines.join("\r\n");
}
