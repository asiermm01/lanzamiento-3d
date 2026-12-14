// Genera public/models/ritmo-{m}-{acabado}-{base}.glb/.usdz (18 configuraciones) a partir del modelo real.
// Necesario para la RA nativa (Scene Viewer en Android y Quick Look en iOS), que exige archivos con URL pública.
// Uso: npm run build && node scripts/export-models.mjs
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const PORT = 4192;
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], {
  stdio: "ignore",
});
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto(`http://localhost:${PORT}/?poster`);
await page.waitForFunction(() => window.__ritmo?.exportModel, null, { timeout: 60_000 });
mkdirSync("public/models", { recursive: true });
let total = 0;
for (const modules of [2, 3, 4])
  for (const finish of ["roble", "nogal", "salvia"])
    for (const base of ["zocalo", "patas"])
      for (const format of ["glb", "usdz"]) {
        const b64 = await page.evaluate(
          ([c, f]) => window.__ritmo.exportModel(c, f),
          [{ modules, finish, base }, format],
        );
        const buf = Buffer.from(b64, "base64");
        total += buf.length;
        writeFileSync(`public/models/ritmo-${modules}-${finish}-${base}.${format}`, buf);
      }
console.log(`36 archivos, ${(total / 1024 / 1024).toFixed(1)} MB en total`);
await browser.close();
server.kill();
process.exit(0);
