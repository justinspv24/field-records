import { FARM, PRODUCTS } from "../domain/farm.ts";
import { fieldTotals, RULES } from "../domain/rules.ts";
import { buildCsv, recordsForYear } from "../domain/report.ts";
import { cropOf, fmt } from "../format.ts";
import { useStore } from "../state/store.ts";
import { useState } from "react";
import { FieldSheet } from "./FieldSheet.tsx";

/** The year's fertilizer record per field, ready to show an inspector or to download. */
export function ReportView({ year, organicNPerHa }: { year: number; organicNPerHa: number }) {
  const state = useStore();
  const records = recordsForYear(state.records, year);
  const rows = state.fields.map((f) => ({ f, t: fieldTotals(f, state.records, PRODUCTS, year) }));
  const maxN = Math.max(1, ...rows.map((r) => r.t.nPerHa));
  const [sheetId, setSheetId] = useState(state.fields[0]?.id ?? "");
  const sheetField = state.fields.find((f) => f.id === sheetId);
  const lateOrIncomplete = records.filter((r) => r.warnings.length > 0).length;

  const download = () => {
    const blob = new Blob([buildCsv(state.fields, state.records, year)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `fertilizer-records-${year}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  };

  return (
    <section className="report" aria-labelledby="report-title">
      <div className="report-head">
        <div>
          <h2 id="report-title">Fertilizer record {year}</h2>
          <p className="hint">{FARM.name}, {FARM.place}. Kept on the farm and shown on inspection.</p>
        </div>
        <div className="actions">
          <button type="button" className="primary" onClick={download}>Download CSV</button>
          <button type="button" className="ghost" onClick={() => window.print()}>Print</button>
        </div>
      </div>

      <dl className="report-facts">
        <div><dt>Applications recorded</dt><dd>{records.length}</dd></div>
        <div><dt>Recorded late or incomplete</dt><dd>{lateOrIncomplete}</dd></div>
        <div>
          <dt>Organic N, farm average</dt>
          <dd>{fmt(organicNPerHa)} of {RULES.ORGANIC_N_CAP_PER_HA} kg/ha</dd>
        </div>
      </dl>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Crop</th>
              <th scope="col" className="num">Size</th>
              <th scope="col" className="num">Applications</th>
              <th scope="col">Total N per ha</th>
              <th scope="col" className="num">Organic N kg/ha</th>
              <th scope="col" className="num">P₂O₅ kg/ha</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ f, t }) => (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{cropOf(f)?.label}</td>
                <td className="num">{fmt(f.ha)} ha</td>
                <td className="num">{t.count}</td>
                <td>
                  <span className="bar-cell">
                    <span className="bar" style={{ width: `${(t.nPerHa / maxN) * 100}%` }} />
                    <span className="bar-value">{fmt(t.nPerHa)} kg</span>
                  </span>
                </td>
                <td className="num">{fmt(t.organicNPerHa)}</td>
                <td className="num">{fmt(t.p2o5PerHa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="sheet-bar">
        <h2>Field card (official form)</h2>
        <div className="actions">
          <label>
            <span className="sr-only">Field</span>
            <select value={sheetId} onChange={(e) => setSheetId(e.target.value)}>
              {state.fields.map((f) => (
                <option key={f.id} value={f.id}>{f.id} {f.name}</option>
              ))}
            </select>
          </label>
          <button type="button" className="primary" onClick={() => { document.body.classList.add("print-sheet"); window.print(); document.body.classList.remove("print-sheet"); }}>
            Print field card
          </button>
        </div>
      </div>
      {sheetField && <FieldSheet field={sheetField} records={state.records} year={year} />}
    </section>
  );
}
