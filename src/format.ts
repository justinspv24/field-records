import { CROPS, PRODUCTS, type Crop, type Field, type Product } from "./domain/farm.ts";

const one = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
export const fmt = (x: number): string => one.format(x);

const longDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const niceDate = (iso: string): string => longDate.format(new Date(`${iso}T00:00:00Z`));

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const cropOf = (field: Field): Crop | undefined => CROPS.find((c) => c.id === field.crop);
export const productOf = (id: string): Product | undefined => PRODUCTS.find((p) => p.id === id);
