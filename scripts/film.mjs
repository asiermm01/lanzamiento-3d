// Graba el vídeo de demostración fotograma a fotograma con un reloj simulado:
// cada fotograma avanza exactamente 1/30 s, así el resultado es fluido aunque el render por CPU sea lento.
// Uso: node scripts/film.mjs [escritorio|movil]  →  out/film-<modo>/0000.jpg…
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";

const mode = process.argv[2] ?? "escritorio";
const FPS = 30;
const PORT = 4175;
const out = `out/film-${mode}`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const mobile = mode === "movil";
const page = await browser.newPage(
  mobile
    ? { viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
);
await page.clock.install();
await page.goto(`http://localhost:${PORT}/?poster`);
for (let i = 0; i < 200 && !(await page.evaluate(() => "__ritmo" in window)); i++) await page.clock.runFor(100);
await page.evaluate(() => document.fonts.ready);
await page.clock.runFor(1500);

const tops = await page.evaluate(() =>
  ["revelacion", "ritmo", "materia", "modular", "oficio", "configura"].map((id) => {
    const el = document.getElementById(id);
    return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : 0;
  }),
);
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

// Guion: pausa inicial, recorrido sección a sección y configurador
const shots = [];
const hold = (s, y) => {
  for (let i = 0; i < s * FPS; i++) shots.push({ y });
};
const move = (s, a, b) => {
  const n = Math.round(s * FPS);
  for (let i = 1; i <= n; i++) shots.push({ y: a + (b - a) * ease(i / n) });
};
hold(1.4, 0);
for (let i = 1; i < tops.length; i++) {
  move(1.1, tops[i - 1], tops[i]);
  hold(i === tops.length - 1 ? 0.6 : 0.9, tops[i]);
}
const yc = tops.at(-1);
const actions = [
  { at: 0.3, sel: 'input[name="modules"][value="4"]' },
  { at: 1.6, sel: 'input[name="finish"][value="nogal"]' },
  { at: 2.9, sel: 'input[name="base"][value="patas"]' },
  { at: 4.2, sel: 'input[name="finish"][value="salvia"]' },
];
const startConf = shots.length;
hold(7.2, yc);
for (const a of actions) shots[startConf + Math.round(a.at * FPS)].act = a.sel;
// Giro con el deslizador al final
for (let i = 0; i < 1.4 * FPS; i++)
  shots[startConf + Math.round(5.3 * FPS) + i].angle = Math.round(35 * ease(i / (1.4 * FPS)));

console.log(`${shots.length} fotogramas (${(shots.length / FPS).toFixed(1)} s)`);
for (const [i, s] of shots.entries()) {
  await page.evaluate(({ y, act, angle }) => {
    window.scrollTo(0, y);
    if (act) document.querySelector(act)?.click();
    if (angle !== undefined) {
      const r = document.getElementById("angulo");
      if (r) {
        r.value = String(angle);
        r.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  }, s);
  await page.clock.runFor(1000 / FPS);
  await page.screenshot({ path: `${out}/${String(i).padStart(4, "0")}.jpg`, type: "jpeg", quality: 82 });
  if (i % 60 === 0) console.log(`${i}/${shots.length}`);
}
await browser.close();
server.kill();
process.exit(0);
