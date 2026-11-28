// Check: the dashboard can still be installed as an app.
// A browser offers "Install" only when the manifest is valid and its icons really exist at
// the sizes it claims; a phone shows a blank square when they do not. Nothing breaks
// loudly when that goes wrong, so it is checked here.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "public");

// Width and height from a PNG's IHDR chunk, or null if the file is not a PNG.
function pngSize(path) {
  const head = readFileSync(path).subarray(0, 24);
  if (head.length < 24 || head.toString("latin1", 1, 4) !== "PNG" || head.toString("latin1", 12, 16) !== "IHDR") return null;
  return `${head.readUInt32BE(16)}x${head.readUInt32BE(20)}`;
}

function link(html, rel) {
  const tag = html.match(new RegExp(`<link[^>]*rel="${rel}"[^>]*>`));
  return tag?.[0].match(/href="\/?([^"]+)"/)?.[1] ?? null;
}

export function appTests() {
  const results = [];
  const test = (name, fn) => {
    let problem;
    try {
      problem = fn();
    } catch (error) {
      problem = error.message;
    }
    results.push(problem ? `${name}: ${problem}` : null);
  };

  const manifest = JSON.parse(readFileSync(join(pub, "manifest.webmanifest"), "utf8"));
  const html = readFileSync(join(root, "index.html"), "utf8");
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];

  test("manifest names the app and opens it standalone", () => {
    const missing = ["name", "short_name", "start_url"].filter((k) => !manifest[k]);
    if (missing.length) return `missing ${missing.join(", ")}`;
    if (manifest.display !== "standalone") return `display is "${manifest.display}", not "standalone"`;
  });

  for (const [size, purpose] of [["192x192", "any"], ["512x512", "any"], ["512x512", "maskable"]]) {
    test(`manifest has a ${size} ${purpose} icon`, () => {
      if (!icons.some((i) => i.sizes === size && (i.purpose ?? "any").split(" ").includes(purpose))) return "not listed";
    });
  }

  for (const icon of icons) {
    test(`icon ${icon.src} is a real ${icon.sizes} PNG`, () => {
      const path = join(pub, icon.src.replace(/^\.?\//, ""));
      if (!existsSync(path)) return "file missing from public/";
      const size = pngSize(path);
      if (size !== icon.sizes) return size ? `it is ${size}` : "not a PNG";
    });
  }

  for (const rel of ["manifest", "icon", "apple-touch-icon"]) {
    test(`index.html links its ${rel}`, () => {
      const href = link(html, rel);
      if (!href) return "no <link> tag";
      if (!existsSync(join(pub, href))) return `${href} is missing from public/`;
    });
  }

  test("the iPhone icon is 180x180", () => {
    const href = link(html, "apple-touch-icon");
    const size = href && existsSync(join(pub, href)) ? pngSize(join(pub, href)) : null;
    if (size !== "180x180") return `it is ${size ?? "missing"}`;
  });

  const app = readFileSync(join(root, "src", "App.tsx"), "utf8");
  for (const shortcut of manifest.shortcuts ?? []) {
    test(`shortcut "${shortcut.name}" opens a real tab`, () => {
      const tab = shortcut.url.split("#")[1];
      if (!tab || !app.includes(`id: "${tab}"`)) return `${shortcut.url} is not a tab in src/App.tsx`;
    });
  }

  test("the service worker template can be filled in by the build", () => {
    if (!readFileSync(join(root, "src", "sw.js"), "utf8").includes("const BUILD = __BUILD__;")) {
      return 'src/sw.js lost the line "const BUILD = __BUILD__;" that sw-build.js fills in';
    }
  });

  const problems = results.filter(Boolean);
  return { passed: results.length - problems.length, total: results.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = appTests();
  console.log(`App install: ${result.passed} of ${result.total} correct`);
  for (const p of result.problems) console.log(`  WRONG  ${p}`);
  process.exit(result.problems.length === 0 ? 0 : 1);
}
