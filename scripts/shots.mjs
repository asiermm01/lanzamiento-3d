// Capturas de cada sección en escritorio y móvil (Chromium con SwiftShader).
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const PORT = 4173;
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const errors = [];
const sections = (process.argv[2] ?? "revelacion,ritmo,materia,modular,oficio,configura,especificaciones").split(",");
for (const [name, vp] of [
  ["desk", { width: 1440, height: 900 }],
  ["movil", { width: 390, height: 844 }],
]) {
  if (process.argv[3] && process.argv[3] !== name) continue;
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
  page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForTimeout(4000);
  for (const id of sections) {
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      const y = el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.25;
      const extra = el.offsetHeight > window.innerHeight * 1.5 ? el.offsetHeight * 0.45 : 0;
      window.__ritmo?.lenis?.scrollTo(Math.max(0, y + extra), { immediate: true });
      window.scrollTo(0, Math.max(0, y + extra));
    }, id);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `out/${name}-${id}.jpg`, quality: 70, type: "jpeg" });
  }
  await page.close();
}
console.log(errors.length ? errors.join("\n") : "sin errores de consola");
await browser.close();
server.kill();
process.exit(0);
