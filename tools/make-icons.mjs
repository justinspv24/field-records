// Draws the app icon: a sprout on the dashboard's gold gradient.
// Writes public/favicon.svg and the PNGs the manifest and iOS ask for.
// Plain Node, no packages: every pixel is supersampled 4x4 against the same shapes the
// SVG uses, so the favicon and the home-screen icons are one drawing.
//
//   node tools/make-icons.mjs
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

// Colours from src/styles.css: --hero-a, --hero-b, --accent-ink.
const GOLD = [0xff, 0xd3, 0x6e];
const CORAL = [0xff, 0x9b, 0x7c];
const INK = [0x1b, 0x15, 0x05];

// The drawing, on a 32 x 32 grid (y grows downwards, like SVG).
const CAPSULES = [
  { a: [16, 24.6], b: [16, 14], r: 1.3 }, // stem
  { a: [8.6, 24.6], b: [23.4, 24.6], r: 1.3 }, // the ground
];
const LEAVES = [
  { p: [16, 16.6], q: [8, 11], r: 6 }, // left leaf
  { p: [16, 14], q: [25, 6.6], r: 6.8 }, // right leaf
];

// A leaf is a lens: the overlap of two circles through p and q.
function lensCircles({ p, q, r }) {
  const mx = (p[0] + q[0]) / 2;
  const my = (p[1] + q[1]) / 2;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const half = Math.hypot(dx, dy) / 2;
  const d = Math.sqrt(r * r - half * half);
  const nx = -dy / (2 * half);
  const ny = dx / (2 * half);
  return [
    [mx + nx * d, my + ny * d],
    [mx - nx * d, my - ny * d],
  ];
}
const LENSES = LEAVES.map((leaf) => ({ r: leaf.r, centres: lensCircles(leaf) }));

function inMark(x, y) {
  for (const { a, b, r } of CAPSULES) {
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy)));
    if (Math.hypot(x - a[0] - t * vx, y - a[1] - t * vy) <= r) return true;
  }
  for (const { r, centres } of LENSES) {
    if (centres.every(([cx, cy]) => Math.hypot(x - cx, y - cy) <= r)) return true;
  }
  return false;
}

function inRoundedSquare(x, y, radius) {
  const cx = Math.min(Math.max(x, radius), 32 - radius);
  const cy = Math.min(Math.max(y, radius), 32 - radius);
  return x >= 0 && x <= 32 && y >= 0 && y <= 32 && Math.hypot(x - cx, y - cy) <= radius;
}

// corner: radius of the tile's corners on the 32 grid (0 = full square, for icons the
// system masks itself). scale: how big the sprout is, so a maskable icon keeps it inside
// the safe circle.
function render(size, { corner, scale }) {
  const SS = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let tile = 0;
      let mark = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 32;
          const y = ((py + (sy + 0.5) / SS) / size) * 32;
          if (corner > 0 && !inRoundedSquare(x, y, corner)) continue;
          tile++;
          if (inMark(16 + (x - 16) / scale, 16 + (y - 16) / scale)) mark++;
        }
      }
      const i = (py * size + px) * 4;
      if (tile === 0) continue;
      const t = (px + py) / (2 * (size - 1));
      const m = mark / tile;
      for (let c = 0; c < 3; c++) {
        const bg = GOLD[c] + (CORAL[c] - GOLD[c]) * t;
        rgba[i + c] = Math.round(bg + (INK[c] - bg) * m);
      }
      rgba[i + 3] = Math.round((tile / (SS * SS)) * 255);
    }
  }
  return png(size, rgba);
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
function svg() {
  const shapes = [
    ...CAPSULES.map(
      ({ a, b, r }) =>
        `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${hex(INK)}" stroke-width="${2 * r}" stroke-linecap="round"/>`,
    ),
    ...LEAVES.map(
      ({ p, q, r }) =>
        `<path d="M${p[0]} ${p[1]}A${r} ${r} 0 0 1 ${q[0]} ${q[1]}A${r} ${r} 0 0 1 ${p[0]} ${p[1]}Z" fill="${hex(INK)}"/>`,
    ),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${hex(GOLD)}"/>
      <stop offset="1" stop-color="${hex(CORAL)}"/>
    </linearGradient>
  </defs>
  <rect width="32" height="32" rx="9" fill="url(#g)"/>
  ${shapes.join("\n  ")}
</svg>
`;
}

const files = {
  "favicon.svg": svg(),
  "icon-192.png": render(192, { corner: 9, scale: 1 }),
  "icon-512.png": render(512, { corner: 9, scale: 1 }),
  // Android crops maskable icons to a circle or squircle: full bleed, sprout inside 80%.
  "icon-maskable-512.png": render(512, { corner: 0, scale: 0.8 }),
  // iOS rounds the corners itself and shows transparency as black.
  "apple-touch-icon.png": render(180, { corner: 0, scale: 0.9 }),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(out, name), data);
  console.log(`wrote public/${name}`);
}
