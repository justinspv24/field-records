// The farm and the fertilizers it uses.
//
// The farm is SIMULATED until Christian confirms his real fields: 50 ha arable,
// 6 crops on 13 fields, near Erlangen. Field names, sizes and harvest dates are ours.
// The map team adds `geometry` (a GeoJSON polygon) to each field.
//
// Fertilizer contents are official values, not ours:
//   Organic fertilizers: Bavarian State Research Center for Agriculture (LfL), base data
//   2025, table 5a (nutrient contents of organic fertilizers at the time of spreading),
//   kg per m³ or t fresh mass.
//   Calcium ammonium nitrate (CAN): 27 % N (Saxony state agriculture office worked
//   example: 190 kg CAN = 51.3 kg N). CAN is ammonium nitrate with lime, so half of its N
//   is ammonium N.

export type LandUse = "arable" | "grassland";

export interface Crop {
  id: string;
  label: string;
  landUse: LandUse;
  colour: string;
}

export interface GeoPolygon {
  type: "Polygon";
  coordinates: number[][][];
}

export interface Field {
  id: string;
  name: string;
  ha: number;
  crop: string;
  /** The day the previous main crop came off this field (YYYY-MM-DD). */
  lastHarvest: string | null;
  /** Whether the written fertilizer-needs calculation for this year exists. */
  needsCalcDone: boolean;
  geometry: GeoPolygon | null;
}

interface ProductBase {
  id: string;
  label: string;
  short: string;
  /** Counts towards the 170 kg N/ha cap. */
  organic: boolean;
  unit: "kg" | "m³" | "t";
  presets: number[];
}

export interface MineralProduct extends ProductBase {
  kind: "mineral";
  nPct: number;
  nh4Pct: number;
  p2o5Pct: number;
}

export interface OrganicProduct extends ProductBase {
  kind: "slurry" | "solid-manure";
  nPerUnit: number;
  nh4PerUnit: number;
  p2o5PerUnit: number;
}

export type Product = MineralProduct | OrganicProduct;

export const FARM = {
  name: "Christian's farm",
  place: "near Erlangen, Middle Franconia, Bavaria",
  simulated: true,
} as const;

export const CROPS: Crop[] = [
  { id: "winter-wheat", label: "Winter wheat", landUse: "arable", colour: "#d9b45a" },
  { id: "winter-barley", label: "Winter barley", landUse: "arable", colour: "#c9a46e" },
  { id: "winter-rapeseed", label: "Winter rapeseed", landUse: "arable", colour: "#f2c230" },
  { id: "winter-rye", label: "Winter rye", landUse: "arable", colour: "#9c8a6a" },
  { id: "silage-maize", label: "Silage maize", landUse: "arable", colour: "#6f9f3c" },
  { id: "potatoes", label: "Potatoes", landUse: "arable", colour: "#a4705a" },
];

export const FIELDS: Field[] = [
  { id: "F01", name: "Church Lane", ha: 4.5, crop: "winter-wheat", lastHarvest: "2026-07-28", needsCalcDone: true, geometry: null },
  { id: "F02", name: "Long Acres", ha: 4.0, crop: "winter-wheat", lastHarvest: "2026-07-28", needsCalcDone: true, geometry: null },
  { id: "F03", name: "High Slope", ha: 3.5, crop: "winter-wheat", lastHarvest: "2026-07-29", needsCalcDone: true, geometry: null },
  { id: "F04", name: "Brook Field", ha: 5.5, crop: "silage-maize", lastHarvest: "2026-09-22", needsCalcDone: true, geometry: null },
  { id: "F05", name: "Sand Field", ha: 4.5, crop: "silage-maize", lastHarvest: "2026-09-23", needsCalcDone: true, geometry: null },
  { id: "F06", name: "Cross Field", ha: 4.2, crop: "winter-barley", lastHarvest: "2026-07-12", needsCalcDone: true, geometry: null },
  { id: "F07", name: "Behind the Barn", ha: 3.8, crop: "winter-barley", lastHarvest: "2026-07-12", needsCalcDone: true, geometry: null },
  { id: "F08", name: "Mill Lane", ha: 4.6, crop: "winter-rapeseed", lastHarvest: "2026-07-18", needsCalcDone: true, geometry: null },
  { id: "F09", name: "Stone Ridge", ha: 3.4, crop: "winter-rapeseed", lastHarvest: "2026-07-18", needsCalcDone: true, geometry: null },
  { id: "F10", name: "Pine Field", ha: 3.1, crop: "winter-rye", lastHarvest: "2026-07-30", needsCalcDone: true, geometry: null },
  { id: "F11", name: "Heath Field", ha: 2.9, crop: "winter-rye", lastHarvest: "2026-07-30", needsCalcDone: true, geometry: null },
  { id: "F12", name: "Ditch Field", ha: 3.3, crop: "potatoes", lastHarvest: "2026-09-08", needsCalcDone: true, geometry: null },
  { id: "F13", name: "Well Field", ha: 2.7, crop: "potatoes", lastHarvest: "2026-09-09", needsCalcDone: false, geometry: null },
];

export const PRODUCTS: Product[] = [
  {
    id: "can",
    label: "Calcium ammonium nitrate (CAN, 27 % N)",
    short: "CAN",
    kind: "mineral",
    organic: false,
    unit: "kg",
    presets: [100, 200, 300],
    nPct: 27,
    nh4Pct: 13.5,
    p2o5Pct: 0,
  },
  {
    id: "dairy-slurry",
    label: "Dairy cattle slurry, arable (7.5 % DM)",
    short: "Dairy slurry",
    kind: "slurry",
    organic: true,
    unit: "m³",
    presets: [10, 20, 30],
    nPerUnit: 3.9,
    nh4PerUnit: 1.95,
    p2o5PerUnit: 1.7,
  },
  {
    id: "bull-slurry",
    label: "Fattening bull slurry (7.5 % DM)",
    short: "Bull slurry",
    kind: "slurry",
    organic: true,
    unit: "m³",
    presets: [10, 20, 30],
    nPerUnit: 4.1,
    nh4PerUnit: 2.05,
    p2o5PerUnit: 1.9,
  },
  {
    id: "cattle-manure",
    label: "Cattle manure, little bedding (18.5 % DM)",
    short: "Cattle manure",
    kind: "solid-manure",
    organic: true,
    unit: "t",
    presets: [5, 10, 20],
    nPerUnit: 3.7,
    nh4PerUnit: 0.37,
    p2o5PerUnit: 2.5,
  },
];
