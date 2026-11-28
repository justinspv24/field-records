import { useMemo, useState } from "react";
import { CROPS, PRODUCTS } from "../domain/farm.ts";
import type { CheckResult } from "../domain/rules.ts";
import { fmt, niceDate, productOf } from "../format.ts";
import { addPlan, preview, submitEntry, today, useStore } from "../state/store.ts";
import { Verdict } from "./Verdict.tsx";

export interface Draft {
  fieldId: string;
  productId: string;
  amount: string;
  appliedDate: string;
  recordedDate: string;
}

interface Props {
  draft: Draft;
  setDraft: (d: Draft) => void;
  notify: (text: string) => void;
}

/** Record an application: pick a field, a fertilizer and an amount; the rules answer as you go. */
export function LogPanel({ draft, setDraft, notify }: Props) {
  const state = useStore();
  const [outcome, setOutcome] = useState<CheckResult | null>(null);
  const product = productOf(draft.productId);
  const amount = Number(draft.amount);
  const update = (patch: Partial<Draft>) => {
    setOutcome(null);
    setDraft({ ...draft, ...patch });
  };

  // A future day can only be planned, so check it as a plan: recorded on the day itself.
  const future = draft.appliedDate > today();
  const live = useMemo(
    () =>
      amount > 0
        ? preview({
            fieldId: draft.fieldId,
            productId: draft.productId,
            amount,
            appliedDate: draft.appliedDate,
            recordedDate: future ? draft.appliedDate : draft.recordedDate,
          })
        : null,
    [draft, amount, future, state],
  );

  const save = () => {
    const result = submitEntry(
      { fieldId: draft.fieldId, productId: draft.productId, amount, appliedDate: draft.appliedDate, recordedDate: draft.recordedDate },
      "form",
    );
    setOutcome(result);
    if (result.status !== "block") {
      const field = state.fields.find((f) => f.id === draft.fieldId);
      notify(`Saved: ${fmt(amount)} ${product?.unit} ${product?.short} on ${field?.name}, ${niceDate(draft.appliedDate)}`);
      setDraft({ ...draft, amount: "" });
    }
  };

  const plan = () => {
    addPlan({ fieldId: draft.fieldId, productId: draft.productId, amount, date: draft.appliedDate });
    const field = state.fields.find((f) => f.id === draft.fieldId);
    notify(`Planned for ${niceDate(draft.appliedDate)}: ${product?.short} on ${field?.name}`);
    setDraft({ ...draft, amount: "" });
  };

  const ready = amount > 0 && draft.appliedDate && draft.recordedDate;

  return (
    <form
      className="log"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) save();
      }}
    >
      <h2>Record an application</h2>

      <fieldset>
        <legend>Field</legend>
        <div className="field-chips">
          {CROPS.map((crop) => {
            const fields = state.fields.filter((f) => f.crop === crop.id);
            if (fields.length === 0) return null;
            return (
              <div className="chip-group" key={crop.id}>
                <span className="chip-group-label">{crop.label}</span>
                <div className="chips">
                {fields.map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    className={`chip${f.id === draft.fieldId ? " on" : ""}`}
                    aria-pressed={f.id === draft.fieldId}
                    onClick={() => update({ fieldId: f.id })}
                  >
                    {f.name} <small>{fmt(f.ha)} ha</small>
                  </button>
                ))}
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend>Fertilizer</legend>
        <div className="segments">
          {PRODUCTS.map((p) => (
            <button
              type="button"
              key={p.id}
              className={`segment${p.id === draft.productId ? " on" : ""}`}
              aria-pressed={p.id === draft.productId}
              title={p.label}
              onClick={() => update({ productId: p.id, amount: "" })}
            >
              {p.short}
            </button>
          ))}
        </div>
        {product && <p className="hint">{product.label}</p>}
      </fieldset>

      <div className="amount-row">
        <label className="amount">
          <span>Amount in {product?.unit}</span>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.1"
            value={draft.amount}
            onChange={(e) => update({ amount: e.target.value })}
            placeholder="0"
          />
        </label>
        <div className="presets" aria-label="Quick amounts">
          {product?.presets.map((n) => (
            <button type="button" key={n} className="preset" onClick={() => update({ amount: String(n) })}>
              {n} {product.unit}
            </button>
          ))}
        </div>
      </div>

      <div className="dates">
        <label>
          <span>Spread on</span>
          <input type="date" value={draft.appliedDate} onChange={(e) => update({ appliedDate: e.target.value })} required />
        </label>
        <label>
          <span>Recorded on</span>
          <input type="date" value={draft.recordedDate} max={today()} onChange={(e) => update({ recordedDate: e.target.value })} required />
        </label>
      </div>

      <Verdict result={outcome ?? live} mode={outcome ? "saved" : "preview"} />

      <div className="actions">
        <button type="submit" className="primary" disabled={!ready || future || live?.status === "block"}>
          Save record
        </button>
        <button type="button" className={future ? "primary" : "ghost"} disabled={!ready} onClick={plan}>
          Plan for {draft.appliedDate ? niceDate(draft.appliedDate) : "this day"}
        </button>
      </div>
      <p className="hint">
        {future
          ? `${niceDate(draft.appliedDate)} is still ahead, so it can be planned but not recorded yet.`
          : "Pick any day in the calendar to change the date."}
      </p>
    </form>
  );
}
