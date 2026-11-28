// Draws the Azoterra app icon: a seedling growing out of layered earth, on cream.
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

// The drawing, on a 1024 x 1024 grid (y grows downwards, like SVG). Colours from the logo kit.
const GRID = 1024;
const CORNER = 229; // corner radius of the tile
const CREAM_LIGHT = "#fffaf0"; // top of the tile
const CREAM = "#efe3c8"; // bottom of the tile
// The earth: the lower half of a circle, in three layers.
const BOWL = { cx: 512, cy: 610, r: 310 };
const LAYERS = [
  { top: 610, height: 90, colour: "#a8713a" }, // topsoil
  { top: 700, height: 90, colour: "#8b5a2b" }, // soil
  { top: 790, height: 160, colour: "#5f3b1d" }, // subsoil
];
// The stem: one cubic curve, stroked with round ends.
const STEM = { points: [[512, 640], [512, 520], [506, 430], [512, 330]], width: 34, colour: "#1f8a3f" };
// A leaf is a lens drawn upright around (0, 0), then turned and moved into place:
// M0 -half C bulge -inner, bulge inner, 0 half C -bulge inner, -bulge -inner, 0 -half Z
const LEAVES = [
  { at: [410, 420], turn: -52, half: 125, bulge: 70, inner: 60, colour: "#34c759" },
  { at: [618, 360], turn: 52, half: 140, bulge: 78, inner: 66, colour: "#24a148" },
];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function cubic([p0, p1, p2, p3], t) {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
}

// The stem as a polyline, and its bounding box.
const STEM_LINE = Array.from({ length: 65 }, (_, i) => cubic(STEM.points, i / 64));
const STEM_BOX = box(STEM_LINE, STEM.width / 2);

function inStem(x, y) {
  if (!inBox(STEM_BOX, x, y)) return false;
  const r = STEM.width / 2;
  for (let i = 1; i < STEM_LINE.length; i++) {
    const [ax, ay] = STEM_LINE[i - 1];
    const [bx, by] = STEM_LINE[i];
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
    if (Math.hypot(x - ax - t * vx, y - ay - t * vy) <= r) return true;
  }
  return false;
}

// A leaf's outline is symmetric: its right edge runs from (0, -half) to (0, half), and a point
// is inside when it is no further from the middle line than that edge at the same height.
const LEAF_SHAPES = LEAVES.map((leaf) => {
  const edge = Array.from({ length: 257 }, (_, i) =>
    cubic([[0, -leaf.half], [leaf.bulge, -leaf.inner], [leaf.bulge, leaf.inner], [0, leaf.half]], i / 256),
  );
  const a = (leaf.turn * Math.PI) / 180;
  const toGrid = ([u, v]) => [leaf.at[0] + u * Math.cos(a) - v * Math.sin(a), leaf.at[1] + u * Math.sin(a) + v * Math.cos(a)];
  const outline = [...edge, ...edge.map(([u, v]) => [-u, v])].map(toGrid);
  return { leaf, edge, cos: Math.cos(a), sin: Math.sin(a), box: box(outline, 2) };
});

function inLeaf({ leaf, edge, cos, sin, box: b }, x, y) {
  if (!inBox(b, x, y)) return false;
  const dx = x - leaf.at[0];
  const dy = y - leaf.at[1];
  const u = cos * dx + sin * dy;
  const v = -sin * dx + cos * dy;
  if (v < -leaf.half || v > leaf.half) return false;
  let lo = 0;
  let hi = edge.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (edge[mid][1] < v) lo = mid;
    else hi = mid;
  }
  return Math.abs(u) <= Math.max(edge[lo][0], edge[hi][0]);
}

function box(points, pad) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}
function inBox([x0, y0, x1, y1], x, y) {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

function inRoundedSquare(x, y) {
  const cx = Math.min(Math.max(x, CORNER), GRID - CORNER);
  const cy = Math.min(Math.max(y, CORNER), GRID - CORNER);
  return x >= 0 && x <= GRID && y >= 0 && y <= GRID && Math.hypot(x - cx, y - cy) <= CORNER;
}

const LAYER_RGB = LAYERS.map((l) => rgb(l.colour));
const STEM_RGB = rgb(STEM.colour);
const LEAF_RGB = LEAVES.map((l) => rgb(l.colour));
const TOP_RGB = rgb(CREAM_LIGHT);
const BOTTOM_RGB = rgb(CREAM);

// The colour at one point of the drawing, painted in the SVG's order: earth, stem, leaves.
function colourAt(x, y) {
  for (let i = LEAF_SHAPES.length - 1; i >= 0; i--) if (inLeaf(LEAF_SHAPES[i], x, y)) return LEAF_RGB[i];
  if (inStem(x, y)) return STEM_RGB;
  if (y >= BOWL.cy && Math.hypot(x - BOWL.cx, y - BOWL.cy) <= BOWL.r) {
    const i = LAYERS.findIndex((l) => y < l.top + l.height);
    return LAYER_RGB[i === -1 ? LAYERS.length - 1 : i];
  }
  return null;
}

// rounded: cut the tile's corners (false = full square, for icons the system masks itself).
// scale: how big the seedling is, so a maskable icon keeps it inside the safe circle.
function render(size, { rounded, scale }) {
  const SS = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let tile = 0;
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * GRID;
          const y = ((py + (sy + 0.5) / SS) / size) * GRID;
          if (rounded && !inRoundedSquare(x, y)) continue;
          tile++;
          const t = y / GRID;
          const colour =
            colourAt(GRID / 2 + (x - GRID / 2) / scale, GRID / 2 + (y - GRID / 2) / scale) ??
            TOP_RGB.map((c, k) => c + (BOTTOM_RGB[k] - c) * t);
          for (let c = 0; c < 3; c++) sum[c] += colour[c];
        }
      }
      if (tile === 0) continue;
      const i = (py * size + px) * 4;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(sum[c] / tile);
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

function svg() {
  const [p0, p1, p2, p3] = STEM.points;
  const layers = LAYERS.map(
    (l) => `<rect x="${BOWL.cx - BOWL.r - 22}" y="${l.top}" width="${2 * BOWL.r + 60}" height="${l.height}" fill="${l.colour}"/>`,
  );
  const leaves = LEAVES.map(
    ({ at, turn, half, bulge, inner, colour }) =>
      `<g transform="translate(${at[0]} ${at[1]}) rotate(${turn})">
    <path d="M0 -${half} C ${bulge} -${inner}, ${bulge} ${inner}, 0 ${half} C -${bulge} ${inner}, -${bulge} -${inner}, 0 -${half} Z" fill="${colour}"/>
  </g>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}" role="img" aria-label="Azoterra">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${CREAM_LIGHT}"/>
      <stop offset="1" stop-color="${CREAM}"/>
    </linearGradient>
    <clipPath id="half"><path d="M${BOWL.cx - BOWL.r} ${BOWL.cy} A${BOWL.r} ${BOWL.r} 0 0 0 ${BOWL.cx + BOWL.r} ${BOWL.cy} Z"/></clipPath>
  </defs>
  <rect width="${GRID}" height="${GRID}" rx="${CORNER}" fill="url(#bg)"/>
  <g clip-path="url(#half)">
    ${layers.join("\n    ")}
  </g>
  <path d="M${p0.join(" ")} C ${p1.join(" ")}, ${p2.join(" ")}, ${p3.join(" ")}" fill="none" stroke="${STEM.colour}" stroke-width="${STEM.width}" stroke-linecap="round"/>
  ${leaves.join("\n  ")}
</svg>
`;
}

const files = {
  "favicon.svg": svg(),
  "icon-192.png": render(192, { rounded: true, scale: 1 }),
  "icon-512.png": render(512, { rounded: true, scale: 1 }),
  // Android crops maskable icons to a circle or squircle: full bleed, seedling inside 80%.
  "icon-maskable-512.png": render(512, { rounded: false, scale: 0.8 }),
  // iOS rounds the corners itself and shows transparency as black.
  "apple-touch-icon.png": render(180, { rounded: false, scale: 1 }),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(out, name), data);
  console.log(`wrote public/${name}`);
}
