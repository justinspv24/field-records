import { useState } from "react";
import { PRODUCTS } from "../domain/farm.ts";
import { nutrients } from "../domain/rules.ts";
import { fmt, niceDate, productOf } from "../format.ts";
import { deleteRecord, restoreRecord, useStore, type SavedRecord } from "../state/store.ts";

interface Props {
  year: number;
  notify: (text: string, undo?: () => void) => void;
}

const SOURCE = { form: "Form", chat: "Chat", voice: "Voice", plan: "Plan" } as const;

/** Every saved application for the year, filterable, with undo on delete. */
export function RecordsView({ year, notify }: Props) {
  const state = useStore();
  const [fieldFilter, setFieldFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");

  const rows = state.records
    .filter((r) => r.appliedDate.startsWith(String(year)))
    .filter((r) => fieldFilter === "all" || r.fieldId === fieldFilter)
    .filter((r) => productFilter === "all" || r.productId === productFilter)
    .sort((a, b) => b.appliedDate.localeCompare(a.appliedDate));

  const remove = (r: SavedRecord) => {
    const gone = deleteRecord(r.id);
    if (gone) notify(`Deleted the record from ${niceDate(r.appliedDate)}`, () => restoreRecord(gone));
  };

  return (
    <section className="records" aria-labelledby="records-title">
      <div className="records-head">
        <h2 id="records-title">Records {year}</h2>
        <div className="filters">
          <label>
            <span>Field</span>
            <select value={fieldFilter} onChange={(e) => setFieldFilter(e.target.value)}>
              <option value="all">All fields</option>
              {state.fields.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Fertilizer</span>
            <select value={productFilter} onChange={(e) => setProductFilter(e.target.value)}>
              <option value="all">All fertilizers</option>
              {PRODUCTS.map((p) => (
                <option key={p.id} value={p.id}>{p.short}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="empty">
          No records match. Record an application on the Today tab, and it shows up here.
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Spread on</th>
                <th scope="col">Field</th>
                <th scope="col">Fertilizer</th>
                <th scope="col" className="num">Amount</th>
                <th scope="col" className="num">N kg/ha</th>
                <th scope="col" className="num">NH₄-N kg/ha</th>
                <th scope="col" className="num">P₂O₅ kg/ha</th>
                <th scope="col">Recorded</th>
                <th scope="col">Via</th>
                <th scope="col"><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const f = state.fields.find((x) => x.id === r.fieldId);
                const p = productOf(r.productId);
                const n = p ? nutrients(p, r.amount) : { nTotal: 0, nh4: 0, p2o5: 0 };
                const ha = f?.ha ?? 1;
                return (
                  <tr key={r.id}>
                    <td>{niceDate(r.appliedDate)}</td>
                    <td>{f?.name ?? r.fieldId}</td>
                    <td>{p?.short ?? r.productId}</td>
                    <td className="num">{fmt(r.amount)} {p?.unit}</td>
                    <td className="num">{fmt(n.nTotal / ha)}</td>
                    <td className="num">{fmt(n.nh4 / ha)}</td>
                    <td className="num">{fmt(n.p2o5 / ha)}</td>
                    <td>
                      {niceDate(r.recordedDate)}
                      {r.warnings.length > 0 && (
                        <span className="warn-flag" title={r.warnings.join("\n")}>late or incomplete</span>
                      )}
                    </td>
                    <td>{SOURCE[r.source]}</td>
                    <td>
                      <button type="button" className="text small" onClick={() => remove(r)}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
