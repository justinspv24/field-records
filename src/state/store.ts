// The dashboard's data: fields, saved records and planned applications.
// Kept in the browser (localStorage), so a reload keeps Christian's entries.
//
// The map and the voice input plug in through window.farmApp (see INTEGRATION.md).
import { useSyncExternalStore } from "react";
import { CROPS, FIELDS, PRODUCTS, type Field, type GeoPolygon } from "../domain/farm.ts";
import { addDays, checkEntry, type CheckResult, type Context, type Entry } from "../domain/rules.ts";
import { setNoteParser, setSpeechInput, setSpeechOutput } from "../assistant/adapters.ts";

export type Source = "form" | "chat" | "voice" | "plan";

export interface SavedRecord extends Entry {
  id: string;
  source: Source;
  warnings: string[];
}

export interface Plan {
  id: string;
  fieldId: string;
  productId: string;
  amount: number;
  date: string;
  check: CheckResult;
}

export interface State {
  fields: Field[];
  records: SavedRecord[];
  plans: Plan[];
  selectedFieldId: string | null;
}

const KEY = "field-records-v3";
const listeners = new Set<() => void>();

function load(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved && Array.isArray(saved.fields) && Array.isArray(saved.records) && Array.isArray(saved.plans)) {
      return { fields: saved.fields, records: saved.records, plans: saved.plans, selectedFieldId: null };
    }
  } catch {
    // Storage can be blocked or hold an old shape; start fresh then.
  }
  return { fields: structuredClone(FIELDS), records: [], plans: [], selectedFieldId: null };
}

let state: State = load();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  try {
    const { fields, records, plans } = state;
    localStorage.setItem(KEY, JSON.stringify({ fields, records, plans }));
  } catch {
    // Without storage the dashboard still works for this visit.
  }
  for (const fn of listeners) fn();
}

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const today = (): string => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export const getState = (): State => state;

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useStore(): State {
  return useSyncExternalStore(subscribe, getState);
}

export const context = (): Context => ({ fields: state.fields, products: PRODUCTS, crops: CROPS, records: state.records });

export function selectField(id: string | null): void {
  set({ selectedFieldId: id });
}

function updateField(id: string, patch: Partial<Field>): void {
  set({ fields: state.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  recheckPlans();
}

export function setCrop(fieldId: string, cropId: string): void {
  if (CROPS.some((c) => c.id === cropId)) updateField(fieldId, { crop: cropId });
}

export function setLastHarvest(fieldId: string, date: string | null): void {
  updateField(fieldId, { lastHarvest: date });
}

export function setNeedsCalcDone(fieldId: string, done: boolean): void {
  updateField(fieldId, { needsCalcDone: done });
}

export function setFieldGeometry(fieldId: string, geometry: GeoPolygon | null): void {
  set({ fields: state.fields.map((f) => (f.id === fieldId ? { ...f, geometry } : f)) });
}

/** Checks an entry without saving it. */
export function preview(entry: Entry): CheckResult {
  return checkEntry(entry, context());
}

export type NewEntry = Omit<Entry, "recordedDate"> & { recordedDate?: string };

/** Checks an entry and saves it unless a rule blocks it. */
export function submitEntry(entry: NewEntry, source: Source = "form"): CheckResult & { recordId?: string } {
  const full: Entry = { ...entry, recordedDate: entry.recordedDate ?? today() };
  const result = checkEntry(full, context());
  if (result.status === "block") return result;
  const record: SavedRecord = {
    id: newId(),
    ...full,
    source,
    warnings: result.findings.filter((f) => f.level === "warn").map((f) => `${f.rule}: ${f.message}`),
  };
  set({ records: [...state.records, record], selectedFieldId: full.fieldId });
  recheckPlans();
  return { ...result, recordId: record.id };
}

export function deleteRecord(id: string): SavedRecord | null {
  const record = state.records.find((r) => r.id === id) ?? null;
  if (record) {
    set({ records: state.records.filter((r) => r.id !== id) });
    recheckPlans();
  }
  return record;
}

export function restoreRecord(record: SavedRecord): void {
  set({ records: [...state.records, record] });
  recheckPlans();
}

const checkPlan = (p: Pick<Plan, "fieldId" | "productId" | "amount" | "date">): CheckResult =>
  checkEntry({ fieldId: p.fieldId, productId: p.productId, amount: p.amount, appliedDate: p.date, recordedDate: p.date }, context());

export function addPlan(p: Omit<Plan, "id" | "check">): CheckResult {
  const check = checkPlan(p);
  set({ plans: [...state.plans, { ...p, id: newId(), check }] });
  return check;
}

/** "I'm busy": move the plan and run the rules again for the new date. */
export function postponePlan(id: string, days = 1): CheckResult | null {
  let result: CheckResult | null = null;
  set({
    plans: state.plans.map((p) => {
      if (p.id !== id) return p;
      const date = addDays(p.date, days);
      result = checkPlan({ ...p, date });
      return { ...p, date, check: result };
    }),
  });
  return result;
}

/** Done: the plan becomes a record, spread on the planned day, recorded today. */
export function completePlan(id: string): CheckResult | null {
  const plan = state.plans.find((p) => p.id === id);
  if (!plan) return null;
  const result = submitEntry(
    { fieldId: plan.fieldId, productId: plan.productId, amount: plan.amount, appliedDate: plan.date },
    "plan",
  );
  if (result.status !== "block") set({ plans: state.plans.filter((p) => p.id !== id) });
  return result;
}

export function deletePlan(id: string): void {
  set({ plans: state.plans.filter((p) => p.id !== id) });
}

export function recheckPlans(): void {
  if (state.plans.length === 0) return;
  state = { ...state, plans: state.plans.map((p) => ({ ...p, check: checkPlan(p) })) };
  set({});
}

/** Hooks for the map and voice teams. See INTEGRATION.md. */
export function exposeFarmApp(): void {
  (window as unknown as { farmApp: unknown }).farmApp = {
    getState,
    subscribe: (fn: (s: State) => void) => subscribe(() => fn(state)),
    selectField,
    setFieldGeometry,
    submitEntry: (entry: NewEntry) => submitEntry(entry, "voice"),
    previewEntry: (entry: NewEntry) => preview({ ...entry, recordedDate: entry.recordedDate ?? today() }),
    crops: CROPS,
    products: PRODUCTS,
    // The assistant's models: pass null to go back to the built-in ones.
    setNoteParser,
    setSpeechInput,
    setSpeechOutput,
  };
}
