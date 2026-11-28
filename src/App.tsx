import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FARM, PRODUCTS } from "./domain/farm.ts";
import { nutrients, RULES } from "./domain/rules.ts";
import { fmt } from "./format.ts";
import { selectField, today, useStore } from "./state/store.ts";
import { FieldsView } from "./components/FieldsView.tsx";
import { LogPanel, type Draft } from "./components/LogPanel.tsx";
import { Plans } from "./components/Plans.tsx";
import { RecordsView } from "./components/RecordsView.tsx";
import { ReportView } from "./components/ReportView.tsx";
import { SeasonStrip } from "./components/SeasonStrip.tsx";
import { Assistant } from "./components/Assistant.tsx";
import { InstallApp, UpdateReady } from "./components/AppShell.tsx";

const TABS = [
  { id: "today", label: "Today" },
  { id: "fields", label: "Fields" },
  { id: "records", label: "Records" },
  { id: "report", label: "Report" },
] as const;
type TabId = (typeof TABS)[number]["id"];

interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

const tabFromHash = (): TabId => {
  const id = window.location.hash.slice(1);
  return (TABS.find((t) => t.id === id)?.id ?? "today") as TabId;
};

export function App() {
  const state = useStore();
  const [tab, setTab] = useState<TabId>(tabFromHash);
  const [draft, setDraft] = useState<Draft>({
    fieldId: "F01",
    productId: "dairy-slurry",
    amount: "",
    appliedDate: today(),
    recordedDate: today(),
  });

  const years = useMemo(() => {
    const set = new Set([Number(today().slice(0, 4))]);
    for (const r of state.records) set.add(Number(r.appliedDate.slice(0, 4)));
    return [...set].sort((a, b) => b - a);
  }, [state.records]);
  const [year, setYear] = useState(Number(today().slice(0, 4)));

  const area = state.fields.reduce((s, f) => s + f.ha, 0);
  const organicNPerHa = useMemo(() => {
    let kg = 0;
    for (const r of state.records) {
      const p = PRODUCTS.find((x) => x.id === r.productId);
      if (p?.organic && r.appliedDate.startsWith(String(year))) kg += nutrients(p, r.amount).nTotal;
    }
    return kg / area;
  }, [state.records, year, area]);
  const gauge = Math.min(100, (organicNPerHa / RULES.ORGANIC_N_CAP_PER_HA) * 100);
  const dueCount = state.plans.filter((p) => p.date <= today()).length;

  const go = (id: TabId) => {
    setTab(id);
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(1);
  const notify = useCallback((text: string, undo?: () => void) => {
    const id = nextToast.current++;
    setToasts((t) => [...t.slice(-2), { id, text, undo }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 7000 : 4000);
  }, []);

  return (
    <div className="app">
      <header className="top">
        <img className="brand-icon" src="/favicon.svg" alt="" width="36" height="36" />
        <div className="brand">
          <h1 className="app-name">Azoterra</h1>
          <p className="farm-name">{FARM.name}, {FARM.place}</p>
        </div>
        <label className="year-pick">
          <span className="sr-only">Year</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </header>

      {/* The tab bar floats at the bottom of the screen; it stays here so keyboards reach it first. */}
      <nav className="nav" role="tablist" aria-label="Sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`tab tab-${t.id}${tab === t.id ? " on" : ""}`}
            onClick={() => go(t.id)}
          >
            {t.label}
            {t.id === "today" && dueCount > 0 && <span className="badge" aria-label={`${dueCount} due`}>{dueCount}</span>}
          </button>
        ))}
      </nav>

      {FARM.simulated && (
        <p className="simulated">
          Simulated farm: field names, sizes and harvest dates are ours until Christian confirms his real fields.
          Fertilizer contents and legal limits are official Bavarian values.
        </p>
      )}
      <InstallApp />

      <div className="gauge" title="Organic nitrogen spread this year, as a farm average, against the legal limit">
        <div className="gauge-label">
          <span>Organic N this year</span>
          <strong>{fmt(organicNPerHa)} <small>of {RULES.ORGANIC_N_CAP_PER_HA} kg/ha</small></strong>
        </div>
        <div className="gauge-track" role="meter" aria-valuemin={0} aria-valuemax={RULES.ORGANIC_N_CAP_PER_HA} aria-valuenow={Math.round(organicNPerHa)}>
          <span style={{ width: `${gauge}%` }} />
        </div>
        <p className="gauge-foot">{fmt(area)} ha in {state.fields.length} fields</p>
      </div>

      <main>
        {tab === "today" && (
          <div className="today">
            <LogPanel draft={draft} setDraft={setDraft} notify={notify} />
            <div className="today-side">
              <SeasonStrip
                fieldId={draft.fieldId}
                productId={draft.productId}
                amount={Number(draft.amount)}
                date={draft.appliedDate}
                onPick={(iso) => setDraft({ ...draft, appliedDate: iso, recordedDate: iso > today() ? today() : iso })}
              />
              <Plans notify={notify} />
            </div>
          </div>
        )}
        {tab === "fields" && (
          <FieldsView
            year={year}
            onRecord={(fieldId) => {
              setDraft({ ...draft, fieldId });
              selectField(fieldId);
              go("today");
            }}
          />
        )}
        {tab === "records" && <RecordsView year={year} notify={notify} />}
        {tab === "report" && <ReportView year={year} organicNPerHa={organicNPerHa} />}
      </main>

      <Assistant notify={notify} />

      <div className="toasts" aria-live="polite">
        <UpdateReady />
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.text}</span>
            {t.undo && (
              <button
                type="button"
                className="text"
                onClick={() => {
                  t.undo?.();
                  setToasts((all) => all.filter((x) => x.id !== t.id));
                }}
              >
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
