// Lighthouse móvil y escritorio contra el build local, con umbrales mínimos. Sale con error si no se cumplen.
import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const PORT = 4190;
const MIN = {
  movil: { performance: 85, accessibility: 95, "best-practices": 95, seo: 90 },
  escritorio: { performance: 90, accessibility: 95, "best-practices": 95, seo: 90 },
};
const chrome = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], {
  stdio: "ignore",
});
await new Promise((r) => setTimeout(r, 2500));
let failed = false;
try {
  for (const [name, extra] of [
    ["movil", []],
    ["escritorio", ["--preset=desktop"]],
  ]) {
    const out = `lh-${name}.json`;
    execFileSync(
      "node_modules/.bin/lighthouse",
      [
        `http://localhost:${PORT}/`,
        "--quiet",
        ...extra,
        "--only-categories=performance,accessibility,best-practices,seo",
        "--chrome-flags=--headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader",
        "--output=json",
        `--output-path=${out}`,
      ],
      { env: { ...process.env, CHROME_PATH: chrome }, stdio: "inherit" },
    );
    const cats = JSON.parse(readFileSync(out, "utf8")).categories;
    const scores = Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, Math.round(v.score * 100)]));
    console.log(name, scores);
    for (const [k, min] of Object.entries(MIN[name])) {
      if ((scores[k] ?? 0) < min) {
        console.error(`✗ ${name} ${k}: ${scores[k]} < ${min}`);
        failed = true;
      }
    }
  }
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
