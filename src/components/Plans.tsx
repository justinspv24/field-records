import { fmt, niceDate, productOf } from "../format.ts";
import { completePlan, deletePlan, postponePlan, today, useStore, type Plan } from "../state/store.ts";
import { Verdict } from "./Verdict.tsx";

/** Planned applications: due ones first. Postponing moves a plan and checks the rules again. */
export function Plans({ notify }: { notify: (text: string) => void }) {
  const state = useStore();
  const plans = [...state.plans].sort((a, b) => a.date.localeCompare(b.date));
  const due = plans.filter((p) => p.date <= today());
  const later = plans.filter((p) => p.date > today());

  const title = (p: Plan) => {
    const f = state.fields.find((x) => x.id === p.fieldId);
    const pr = productOf(p.productId);
    return `${fmt(p.amount)} ${pr?.unit ?? ""} ${pr?.short ?? p.productId} on ${f?.name ?? p.fieldId}`;
  };

  const item = (p: Plan) => (
    <li key={p.id} className={`plan ${p.check.status}`}>
      <div className="plan-when">
        <span className="plan-date">{niceDate(p.date)}</span>
        <span className="plan-what">{title(p)}</span>
      </div>
      <Verdict result={p.check} />
      <div className="plan-actions">
        <button
          type="button"
          className="primary small"
          disabled={p.check.status === "block"}
          onClick={() => {
            const r = completePlan(p.id);
            if (r && r.status !== "block") notify(`Done and recorded: ${title(p)}`);
          }}
        >
          Done
        </button>
        <button
          type="button"
          className="ghost small"
          onClick={() => {
            const r = postponePlan(p.id, 1);
            notify(r?.status === "block" ? "Moved to the next day, but that day is not allowed" : "Moved to the next day");
          }}
        >
          I'm busy: next day
        </button>
        <button type="button" className="text small" onClick={() => deletePlan(p.id)}>
          Remove
        </button>
      </div>
    </li>
  );

  return (
    <section className="plans" aria-labelledby="plans-title">
      <h2 id="plans-title">Planned applications</h2>
      {plans.length === 0 && <p className="hint">Nothing planned. Fill in the form and choose Plan.</p>}
      {due.length > 0 && (
        <>
          <h3 className="due-title">Due today or overdue</h3>
          <ul className="plan-list">{due.map(item)}</ul>
        </>
      )}
      {later.length > 0 && (
        <>
          <h3>Coming up</h3>
          <ul className="plan-list">{later.map(item)}</ul>
        </>
      )}
    </section>
  );
}
