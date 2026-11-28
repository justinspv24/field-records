// Build step for the service worker: turns src/sw.js into dist/sw.js with this build's
// version and the list of every file the build wrote, so the app can install itself
// for offline use without anyone keeping that list by hand.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const TOKEN = "const BUILD = __BUILD__;";

// Left out of the install: source maps, and fonts (the browser fetches only the few it needs).
const SKIP = /(^sw\.js$|\.(map|woff2?|ttf)$)/;

function filesIn(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

export function serviceWorker() {
  let root = "";
  let outDir = "";
  return {
    name: "field-records-service-worker",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = filesIn(outDir)
        .map((path) => relative(outDir, path).split("\\").join("/"))
        .filter((file) => !SKIP.test(file))
        .sort();
      const hash = createHash("sha256");
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)));
      const build = { version: hash.digest("hex").slice(0, 12), files };

      const template = readFileSync(join(root, "src", "sw.js"), "utf8");
      if (!template.includes(TOKEN)) throw new Error(`src/sw.js no longer has the line "${TOKEN}"`);
      writeFileSync(join(outDir, "sw.js"), template.replace(TOKEN, () => `const BUILD = ${JSON.stringify(build)};`));
    },
  };
}
