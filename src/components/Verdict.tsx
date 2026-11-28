import type { CheckResult } from "../domain/rules.ts";
import { RULES } from "../domain/rules.ts";
import { fmt } from "../format.ts";

const HEAD = {
  preview: { ok: "Allowed", warn: "Allowed, with a warning", block: "Not allowed" },
  saved: { ok: "Saved", warn: "Saved, with a warning", block: "Not allowed, nothing saved" },
} as const;

/** The rules' answer for one entry, in plain words, with the numbers behind it. */
export function Verdict({ result, mode = "preview" }: { result: CheckResult | null; mode?: "preview" | "saved" }) {
  if (!result) return null;
  const head = HEAD[mode][result.status];
  return (
    <div className={`verdict ${result.status}`} role="status">
      <strong className="verdict-head">{head}</strong>
      {result.nTotal !== undefined && (
        <p className="verdict-numbers">
          {fmt(result.nTotal)} kg N in total, {fmt(result.nPerHa ?? 0)} kg N/ha on {result.fieldName} ({fmt(result.fieldHa ?? 0)} ha)
          {result.organicNPerHa != null && (
            <>. Organic N this year: {fmt(result.organicNPerHa)} of {RULES.ORGANIC_N_CAP_PER_HA} kg/ha farm average</>
          )}
        </p>
      )}
      {result.findings.length > 0 && (
        <ul>
          {result.findings.map((f) => (
            <li key={f.rule + f.message}>
              {f.rule !== "INPUT" && <span className="rule-tag">{f.rule}</span>} {f.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
