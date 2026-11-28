import { useMemo, useState } from "react";
import { seasonVerdicts, type DayVerdict } from "../domain/rules.ts";
import { MONTHS, niceDate, productOf } from "../format.ts";
import { context, today, useStore } from "../state/store.ts";

interface Props {
  fieldId: string;
  productId: string;
  amount: number;
  date: string;
  onPick: (iso: string) => void;
}

const STATUS_WORD = { ok: "Allowed", warn: "Allowed, with a warning", block: "Not allowed" } as const;

/** The year as a calendar: which days this fertilizer may go on this field, and why not. */
export function SeasonStrip({ fieldId, productId, amount, date, onPick }: Props) {
  const state = useStore();
  const year = Number((date || today()).slice(0, 4));
  const field = state.fields.find((f) => f.id === fieldId);
  const product = productOf(productId);

  const days = useMemo(
    () => (field && product ? seasonVerdicts(fieldId, productId, amount, year, context()) : []),
    // context() reads the store, so recompute whenever the store changes.
    [field, product, fieldId, productId, amount, year, state],
  );
  const byMonth = useMemo(() => {
    const months: DayVerdict[][] = MONTHS.map(() => []);
    for (const d of days) months[Number(d.date.slice(5, 7)) - 1].push(d);
    return months;
  }, [days]);

  const spread = new Set(state.records.filter((r) => r.fieldId === fieldId).map((r) => r.appliedDate));
  const planned = new Set(state.plans.filter((p) => p.fieldId === fieldId).map((p) => p.date));
  const allowedDays = days.filter((d) => d.status !== "block").length;

  const [hover, setHover] = useState<DayVerdict | null>(null);
  const shown = hover ?? days.find((d) => d.date === date) ?? null;

  if (!field || !product) {
    return <p className="hint">Choose a field and a fertilizer to see when spreading is allowed.</p>;
  }

  return (
    <div className="season">
      <div className="season-head">
        <h2>When may {product.short.toLowerCase()} go on {field.name}?</h2>
        <p className="season-sub">
          In {year}, {allowedDays} of {days.length} days allowed for {amount > 0 ? `${amount} ${product.unit}` : `1 ${product.unit}`}
        </p>
      </div>

      <div className="cal" role="grid" aria-label={`Allowed days in ${year}`} onMouseLeave={() => setHover(null)}>
        {byMonth.map((monthDays, m) => (
          <div className="cal-row" role="row" key={MONTHS[m]}>
            <span className="cal-month" role="rowheader">{MONTHS[m]}</span>
            {monthDays.map((d) => {
              const classes = [
                "day",
                d.status,
                d.date === date ? "picked" : "",
                d.date === today() ? "today" : "",
                spread.has(d.date) ? "spread" : "",
                planned.has(d.date) ? "planned" : "",
              ].join(" ");
              return (
                <button
                  key={d.date}
                  type="button"
                  role="gridcell"
                  className={classes}
                  aria-label={`${niceDate(d.date)}: ${STATUS_WORD[d.status]}${d.reason ? `. ${d.reason}` : ""}`}
                  aria-selected={d.date === date}
                  onMouseEnter={() => setHover(d)}
                  onFocus={() => setHover(d)}
                  onClick={() => onPick(d.date)}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div className={`readout ${shown?.status ?? ""}`} aria-live="polite">
        {shown ? (
          <>
            <strong>{niceDate(shown.date)}: {STATUS_WORD[shown.status]}</strong>
            {shown.reason && <span>{shown.reason}</span>}
          </>
        ) : (
          <span>Point at a day to see why. Click it to use that date.</span>
        )}
      </div>

      <ul className="legend">
        <li><i className="sw ok" /> Allowed</li>
        <li><i className="sw warn" /> With a warning</li>
        <li><i className="sw block" /> Closed or over a limit</li>
        <li><i className="sw dot" /> Already spread</li>
        <li><i className="sw ring" /> Planned</li>
      </ul>
    </div>
  );
}
