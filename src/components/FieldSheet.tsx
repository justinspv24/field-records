import { FARM, PRODUCTS, type Field } from "../domain/farm.ts";
import { nutrients } from "../domain/rules.ts";
import { recordsForYear } from "../domain/report.ts";
import { cropOf } from "../format.ts";
import type { SavedRecord } from "../state/store.ts";

/**
 * One field's fertilizer record laid out like the official field card
 * (Schlagkartei, § 10 DüV): header block, one row per application, totals,
 * footnotes and signature line. Official labels first, English below in small type.
 */
const de = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const n = (x: number) => de.format(Math.round(x * 100) / 100);
const day = (iso: string) => iso.split("-").reverse().join(".");
const MIN_ROWS = 8;

function L({ de: d, en }: { de: string; en: string }) {
  return (<>{d} <small>({en})</small></>);
}

export function FieldSheet({ field, records, year }: { field: Field; records: SavedRecord[]; year: number }) {
  const rows = recordsForYear(records, year)
    .filter((r) => r.fieldId === field.id)
    .flatMap((r) => {
      const p = PRODUCTS.find((x) => x.id === r.productId);
      if (!p) return [];
      const per = nutrients(p, r.amount);
      const mineral = p.kind === "mineral";
      return [{
        id: r.id,
        date: day(r.appliedDate),
        name: p.label,
        content: mineral
          ? { n: p.nPct, nh4: p.nh4Pct, p: p.p2o5Pct }
          : { n: p.nPerUnit, nh4: p.nh4PerUnit, p: p.p2o5PerUnit },
        amount: `${n(r.amount / field.ha)} ${mineral ? "kg" : p.unit}`,
        n: per.nTotal / field.ha,
        nh4: per.nh4 / field.ha,
        p: per.p2o5 / field.ha,
      }];
    });
  const sum = rows.reduce((s, r) => ({ n: s.n + r.n, nh4: s.nh4 + r.nh4, p: s.p + r.p }), { n: 0, nh4: 0, p: 0 });
  const blanks = Math.max(0, MIN_ROWS - rows.length);

  return (
    <article className="sheet" aria-label={`Field card ${field.id} ${field.name}, ${year}`}>
      <header className="sheet-head">
        <div>
          <h3>Schlagkartei – Aufzeichnung der Düngung</h3>
          <p className="sheet-sub">Field card – fertilizer record</p>
        </div>
        <p className="sheet-year">Düngejahr / Erntejahr: <b>{year}</b></p>
      </header>

      <table className="sheet-meta">
        <tbody>
          <tr>
            <th><L de="Betriebs-Nr." en="farm no." /></th><td className="blank" />
            <th><L de="Betrieb" en="farm" /></th><td>{FARM.name}</td>
          </tr>
          <tr>
            <th><L de="FID-Nummer oder lfd. Nr. laut FNN" en="field ID" /></th><td className="blank" />
            <th><L de="Bezeichnung Feldstück" en="field name" /></th><td>{field.id} {field.name}</td>
          </tr>
          <tr>
            <th><L de="Fläche in ha" en="area" /></th><td>{n(field.ha)} ha</td>
            <th><L de="Fruchtart" en="crop" /></th><td>{cropOf(field)?.label}</td>
          </tr>
          <tr>
            <th><L de="Fläche im Roten Gebiet" en="red zone" /></th><td>☐ ja &nbsp; ☐ nein</td>
            <th><L de="Bedarfswerte lt. Düngebedarfsermittlung" en="needs values" /></th>
            <td><span className="fill" /> kg N/ha &nbsp; <span className="fill" /> kg P₂O₅/ha</td>
          </tr>
        </tbody>
      </table>

      <table className="sheet-grid">
        <thead>
          <tr>
            <th rowSpan={2}>Ausbringdatum<small>date</small></th>
            <th rowSpan={2}>Art des Düngers<small>fertilizer</small></th>
            <th colSpan={4}>Nährstoffgehalte des Düngers<small>contents (kg/dt; kg/m³/t)</small></th>
            <th rowSpan={2}>Düngermenge<small>kg/ha mineral; m³ or t/ha organic</small></th>
            <th colSpan={4}>Ausgebrachte Nährstoffmenge (kg/ha)<small>nutrients applied</small></th>
          </tr>
          <tr>
            <th>N gesamt</th><th>NH₄-N*</th><th>P₂O₅</th><th>K₂O</th>
            <th>N gesamt</th><th>NH₄-N*</th><th>P₂O₅</th><th>K₂O</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.date}</td>
              <td className="left">{r.name}</td>
              <td>{n(r.content.n)}</td><td>{n(r.content.nh4)}</td><td>{n(r.content.p)}</td><td>–</td>
              <td>{r.amount}</td>
              <td>{n(r.n)}</td><td>{n(r.nh4)}</td><td>{n(r.p)}</td><td>–</td>
            </tr>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <tr key={`b${i}`} className="empty-row">{Array.from({ length: 11 }, (_, j) => <td key={j} />)}</tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={7} className="left">Summe <small>(total)</small></th>
            <td>{n(sum.n)}</td><td>{n(sum.nh4)}</td><td>{n(sum.p)}</td><td>–</td>
          </tr>
        </tfoot>
      </table>

      <div className="sheet-notes">
        <p>* Der Anteil an verfügbarem NH₄-N ist bei organischen Düngern / Gärrest anzugeben. <small>(Available NH₄-N must be given for organic fertilizers / digestate.)</small></p>
        <p>Die Aufzeichnung muss spätestens 2 Tage nach der Düngung erfolgen. <small>(Record no later than 2 days after applying.)</small></p>
        <p>K₂O: no potassium content recorded for these fertilizers yet (–).</p>
      </div>

      <div className="sheet-sign">
        <span><L de="Ort, Datum" en="place, date" /></span><i />
        <span><L de="Unterschrift Betriebsinhaber" en="signature" /></span><i />
      </div>
      <footer className="sheet-foot">
        Aufzeichnung nach § 10 DüV – Aufbewahrung 7 Jahre nach Ablauf des Düngejahres. <small>(Record under § 10 DüV – keep 7 years, show on request.)</small>
      </footer>
    </article>
  );
}
