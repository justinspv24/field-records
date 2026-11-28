// Turns the assistant's written replies into something that sounds right when read aloud:
// "20 m³" becomes "20 cubic metres", "2026-07-28" becomes "28 July 2026". The written
// reply on screen stays as it is.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function forSpeech(text: string): string {
  return text
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (all, y: string, m: string, d: string) => {
      const month = MONTHS[Number(m) - 1];
      return month ? `${Number(d)} ${month} ${y}` : all;
    })
    .replace(/kg N\/ha|kg N per hectare/g, "kilograms of nitrogen per hectare")
    .replace(/kg N\b/g, "kilograms of nitrogen")
    .replace(/\bkg can\b/gi, "kilograms of C A N")
    .replace(/\bCAN\b/g, "C A N")
    .replace(/m³/g, "cubic metres")
    .replace(/(\d)\s?kg\b/g, "$1 kilograms")
    .replace(/(\d)\s?dt\b/g, "$1 decitonnes")
    .replace(/(\d)\s?t\b/g, "$1 tonnes")
    .replace(/(\d)\s?ha\b/g, "$1 hectares")
    .replace(/\bin kg\b/g, "in kilograms")
    .replace(/\bin t\b/g, "in tonnes")
    .replace(/\s?%/g, " percent")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits a reply into sentences, so a long reply is read out in short pieces. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
