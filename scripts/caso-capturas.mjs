// Capturas del caso de estudio (caso/img) a partir del build real, con render por CPU a calidad alta.
// Uso: npm run build && node scripts/caso-capturas.mjs [nombre,nombre]
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const PORT = 4176;
const OUT = "caso/img";
mkdirSync(OUT, { recursive: true });
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], {
  stdio: "ignore",
});
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

const DESK = { viewport: { width: 1440, height: 900 } };
const MOBILE = { viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const shots = [
  { name: "portada", ctx: DESK, id: "revelacion" },
  { name: "estrias", ctx: DESK, id: "ritmo", clean: true },
  { name: "despiece", ctx: DESK, id: "oficio" },
  { name: "configurador", ctx: DESK, id: "configura", query: "&m=4&f=nogal&b=patas" },
  { name: "movil-portada", ctx: MOBILE, id: "revelacion" },
  { name: "movil-configurador", ctx: MOBILE, id: "configura", query: "&m=3&f=salvia&b=zocalo" },
];

try {
  const only = process.argv[2]?.split(",");
  for (const s of shots) {
    if (only && !only.includes(s.name)) continue;
    const ctx = await browser.newContext(s.ctx);
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${PORT}/?poster${s.query ?? ""}`);
    await page.waitForFunction(() => "__ritmo" in window, null, { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      window.scrollTo(0, el ? el.getBoundingClientRect().top + window.scrollY : 0);
    }, s.id);
    await page.waitForTimeout(7000); // la cámara llega con amortiguación
    // Solo el mueble, sin textos ni menú
    if (s.clean)
      await page.addStyleTag({ content: "header.site, main, .demo-banner { visibility: hidden !important }" });
    await page.screenshot({ path: `${OUT}/${s.name}.jpg`, type: "jpeg", quality: 80 });
    console.log(s.name);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
