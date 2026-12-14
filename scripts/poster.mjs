// Genera public/poster.jpg (imagen sin WebGL / Open Graph) a partir del render real del hero.
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const PORT = 4174;
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
await page.goto(`http://localhost:${PORT}/?poster`);
await page.waitForTimeout(5000);
await page.addStyleTag({ content: "main,header,.demo-banner,footer,.loader{visibility:hidden!important}" });
await page.waitForTimeout(300);
await page.screenshot({ path: "public/poster.jpg", type: "jpeg", quality: 78 });
const mob = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 });
await mob.goto(`http://localhost:${PORT}/?poster`);
await mob.waitForTimeout(6000);
await mob.addStyleTag({ content: "main,header,.demo-banner,footer,.loader{visibility:hidden!important}" });
await mob.waitForTimeout(300);
await mob.screenshot({ path: "public/poster-movil.jpg", type: "jpeg", quality: 72 });
await browser.close();
server.kill();
process.exit(0);
