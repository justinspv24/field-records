import { useEffect } from "react";
import photo from "../assets/aerial-photo.jpg";
import { CROPS } from "../domain/farm.ts";
import { PHOTO, TRACES, toPhoto, tracedGeometry } from "../domain/aerial.ts";
import { cropOf, fmt } from "../format.ts";
import { selectField, setFieldGeometry, useStore } from "../state/store.ts";

interface Props {
  year: number;
}

/** 100 m as a share of the photo's width. */
const SCALE_PCT = (100 / (PHOTO.width * PHOTO.metresPerPixel)) * 100;

/**
 * The fields on the aerial photo. Each field is coloured by its crop; a field with
 * something spread on it this year gets a marker. Clicking a field selects it, like
 * clicking its card.
 */
export function FieldMap({ year }: Props) {
  const state = useStore();

  // Give every field its traced outline once, through the same call the map contract uses.
  useEffect(() => {
    for (const f of state.fields) {
      if (!f.geometry) {
        const g = tracedGeometry(f.id);
        if (g) setFieldGeometry(f.id, g);
      }
    }
  }, [state.fields]);

  const treated = new Set(
    state.records.filter((r) => r.appliedDate.startsWith(String(year))).map((r) => r.fieldId),
  );
  const drawn = state.fields.filter((f) => f.geometry);
  const cropsShown = CROPS.filter((c) => drawn.some((f) => f.crop === c.id));

  return (
    <figure className="aerial">
      <div className="aerial-frame" style={{ aspectRatio: `${PHOTO.width} / ${PHOTO.height}` }}>
        <img src={photo} alt="Aerial photo of the farm with each field outlined and labelled" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="aerial-shapes">
          {drawn.map((f) => {
            const ring = f.geometry!.coordinates[0].slice(0, -1).map(toPhoto);
            const on = f.id === state.selectedFieldId;
            const crop = cropOf(f);
            return (
              <polygon
                key={f.id}
                points={ring.map((p) => p.join(",")).join(" ")}
                className={`aerial-field${on ? " on" : ""}`}
                style={{ fill: `${crop?.colour ?? "#ffffff"}a6` }}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`${f.name}, ${fmt(f.ha)} ha, ${crop?.label ?? "no crop"}${treated.has(f.id) ? ", spread this year" : ""}`}
                onClick={() => selectField(f.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectField(f.id);
                  }
                }}
              />
            );
          })}
        </svg>
        {drawn.map((f) => {
          const spot = TRACES[f.id]?.label;
          if (!spot) return null;
          const on = f.id === state.selectedFieldId;
          return (
            <span
              key={f.id}
              className={`aerial-label${on ? " on" : ""}`}
              style={{ left: `${spot[0]}%`, top: `${spot[1]}%` }}
              aria-hidden="true"
            >
              <b className="long">{f.name}</b>
              <b className="short">{f.id}</b>
              <small>
                {fmt(f.ha)} ha · {cropOf(f)?.label}
                {treated.has(f.id) && <em> · spread</em>}
              </small>
            </span>
          );
        })}
        <span className="aerial-scale" aria-hidden="true">
          <i style={{ width: `${SCALE_PCT}cqw` }} />
          100 m
        </span>
      </div>
      <figcaption>
        <ul className="aerial-legend">
          {cropsShown.map((c) => (
            <li key={c.id}>
              <span style={{ background: c.colour }} aria-hidden="true" />
              {c.label}
            </li>
          ))}
        </ul>
        <p>
          {PHOTO.credit}. Field outlines traced by hand on the photo, not official boundaries;
          sizes are the recorded field sizes.
        </p>
      </figcaption>
    </figure>
  );
}
