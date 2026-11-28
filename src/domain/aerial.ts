// The aerial photo the field map is drawn on, and the field outlines traced on it.
//
// Photo: Bavarian Surveying Administration (Bayerische Vermessungsverwaltung),
// www.geodaten.bayern.de, licence CC BY 4.0. Digital orthophoto DOP20 from the open WMS
// https://geoservices.bayern.de/od/wms/dop/v1/dop20, layer by_dop20c, cropped to the box
// below and scaled to 1290 x 1410 pixels (about 1 m per pixel).
//
// The outlines were traced by hand on the photo by the map team. They are not official
// field boundaries. Field sizes always come from `field.ha`, never from the drawn area.
import type { GeoPolygon } from "./farm.ts";

export const PHOTO = {
  width: 1290,
  height: 1410,
  /** Longitude and latitude (EPSG:4326) of the photo's edges. */
  west: 12.461225,
  east: 12.478775,
  south: 48.843663,
  north: 48.856338,
  metresPerPixel: 1,
  credit: "Aerial photo: Bayerische Vermessungsverwaltung, www.geodaten.bayern.de (CC BY 4.0)",
} as const;

/** Outline corners in percent of the photo (x from the left, y from the top), plus the label spot. */
interface Trace {
  pts: [number, number][];
  label: [number, number];
}

export const TRACES: Record<string, Trace> = {
  F01: { pts: [[36, 35.5], [54, 35.5], [55.5, 49], [37.5, 51]], label: [45.8, 42.8] },
  F02: { pts: [[35, 25.5], [65, 25], [66, 35], [35.5, 36]], label: [50.4, 30.4] },
  F03: { pts: [[35.5, 10.5], [44, 11], [51.5, 14.5], [49, 25], [35, 25.5]], label: [43.0, 17.3] },
  F04: { pts: [[51.5, 14.5], [64, 14.5], [65, 25], [49, 25]], label: [57.4, 19.8] },
  F05: { pts: [[24.5, 27], [35, 28.5], [37, 50], [26.5, 48.8]], label: [30.8, 38.6] },
  F06: { pts: [[23.5, 49.3], [37.5, 51], [37, 70], [23.5, 68]], label: [30.4, 59.6] },
  F07: { pts: [[37.5, 51], [55.5, 49], [60, 49.5], [60, 69.5], [37, 70.5]], label: [50.0, 57.9] },
  F08: { pts: [[60, 49.5], [69, 45.5], [73, 55], [69, 68.5], [60, 69.5]], label: [66.2, 57.6] },
  F09: { pts: [[66, 18.5], [79, 18.5], [80, 40], [70, 44]], label: [73.8, 30.2] },
  F10: { pts: [[80, 19.5], [96, 19.5], [95.5, 38.5], [80, 40]], label: [87.9, 29.4] },
  F11: { pts: [[70, 44.5], [95, 38.5], [96, 58], [79, 62], [74, 56]], label: [82.8, 51.8] },
  F12: { pts: [[79, 9], [90.5, 8.5], [90.5, 19], [79.5, 19]], label: [84.9, 13.9] },
  F13: { pts: [[17, 70.3], [59, 70.5], [60, 76], [16, 72.7]], label: [38.0, 72.4] },
};

const round = (x: number): number => Math.round(x * 1e7) / 1e7;

/** Photo percent to [longitude, latitude]. Linear is exact enough over 1.3 km. */
export function toLonLat([x, y]: [number, number]): [number, number] {
  return [
    round(PHOTO.west + (x / 100) * (PHOTO.east - PHOTO.west)),
    round(PHOTO.north - (y / 100) * (PHOTO.north - PHOTO.south)),
  ];
}

/** [longitude, latitude] to photo percent. */
export function toPhoto([lon, lat]: number[]): [number, number] {
  return [
    ((lon - PHOTO.west) / (PHOTO.east - PHOTO.west)) * 100,
    ((PHOTO.north - lat) / (PHOTO.north - PHOTO.south)) * 100,
  ];
}

/** The traced outline of a field as a GeoJSON polygon (closed ring), or null if it was not traced. */
export function tracedGeometry(fieldId: string): GeoPolygon | null {
  const t = TRACES[fieldId];
  if (!t) return null;
  const ring = t.pts.map(toLonLat);
  return { type: "Polygon", coordinates: [[...ring, ring[0]]] };
}
