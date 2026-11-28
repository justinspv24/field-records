import { CROPS, PRODUCTS } from "../domain/farm.ts";
import { fieldTotals, nutrients } from "../domain/rules.ts";
import { cropOf, fmt, niceDate, productOf } from "../format.ts";
import { selectField, setCrop, setLastHarvest, setNeedsCalcDone, useStore } from "../state/store.ts";
import { FieldMap } from "./FieldMap.tsx";

interface Props {
  year: number;
  onRecord: (fieldId: string) => void;
}

/** The farm's fields: the map (when mounted), one card per field, and the selected field's details. */
export function FieldsView({ year, onRecord }: Props) {
  const state = useStore();
  const totals = new Map(state.fields.map((f) => [f.id, fieldTotals(f, state.records, PRODUCTS, year)]));
  const maxN = Math.max(1, ...[...totals.values()].map((t) => t.nPerHa));
  const selected = state.fields.find((f) => f.id === state.selectedFieldId) ?? null;

  return (
    <div className="fields-view">
      <div className="fields-main">
        {/* The map lives in this element (see INTEGRATION.md). */}
        <div id="map" className="map-slot">
          <FieldMap year={year} />
        </div>
        <ul className="field-cards">
          {state.fields.map((f) => {
            const t = totals.get(f.id)!;
            const crop = cropOf(f);
            return (
              <li key={f.id}>
                <button
                  type="button"
                  className={`field-card${f.id === state.selectedFieldId ? " on" : ""}`}
                  aria-pressed={f.id === state.selectedFieldId}
                  onClick={() => selectField(f.id)}
                >
                  <span className="fc-top">
                    <span className="fc-name">{f.name}</span>
                    <span className="fc-ha">{fmt(f.ha)} ha</span>
                  </span>
                  <span className="fc-crop">{crop?.label}</span>
                  <span className="fc-bar" aria-hidden="true">
                    <span style={{ width: `${(t.nPerHa / maxN) * 100}%` }} />
                  </span>
                  <span className="fc-n">
                    {t.count ? `${fmt(t.nPerHa)} kg N/ha in ${t.count} ${t.count === 1 ? "application" : "applications"}` : "Nothing spread yet"}
                  </span>
                  {!f.needsCalcDone && <span className="fc-flag">Needs calculation missing</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <aside className={`field-detail${selected ? " open" : ""}`} aria-live="polite">
        {selected ? (
          <>
            <div className="fd-head">
              <h2>{selected.name}</h2>
              <span className="fd-id">{selected.id}, {fmt(selected.ha)} ha</span>
            </div>
            <label>
              <span>Crop this season</span>
              <select value={selected.crop} onChange={(e) => setCrop(selected.id, e.target.value)}>
                {CROPS.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Last harvest of the main crop</span>
              <input
                type="date"
                value={selected.lastHarvest ?? ""}
                onChange={(e) => setLastHarvest(selected.id, e.target.value || null)}
              />
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={selected.needsCalcDone}
                onChange={(e) => setNeedsCalcDone(selected.id, e.target.checked)}
              />
              <span>Fertilizer-needs calculation done for this year</span>
            </label>

            <dl className="fd-totals">
              <div><dt>Total N</dt><dd>{fmt(totals.get(selected.id)!.nPerHa)} kg/ha</dd></div>
              <div><dt>Organic N</dt><dd>{fmt(totals.get(selected.id)!.organicNPerHa)} kg/ha</dd></div>
              <div><dt>Phosphate</dt><dd>{fmt(totals.get(selected.id)!.p2o5PerHa)} kg/ha</dd></div>
            </dl>

            <h3>Spread in {year}</h3>
            <ol className="fd-history">
              {state.records
                .filter((r) => r.fieldId === selected.id && r.appliedDate.startsWith(String(year)))
                .sort((a, b) => b.appliedDate.localeCompare(a.appliedDate))
                .map((r) => {
                  const p = productOf(r.productId);
                  return (
                    <li key={r.id}>
                      <span>{niceDate(r.appliedDate)}</span>
                      <span>{fmt(r.amount)} {p?.unit} {p?.short}</span>
                      <span className="num">{p ? fmt(nutrients(p, r.amount).nTotal / selected.ha) : ""} kg N/ha</span>
                    </li>
                  );
                })}
            </ol>
            {totals.get(selected.id)!.count === 0 && <p className="hint">Nothing recorded on this field in {year}.</p>}

            <button type="button" className="primary" onClick={() => onRecord(selected.id)}>
              Record on {selected.name}
            </button>
          </>
        ) : (
          <p className="hint">Select a field to set its crop and harvest date and to see what went on it.</p>
        )}
      </aside>
    </div>
  );
}
