import { existsSync, readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, chromium } from "playwright-core";
import { type PreviewServer, preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => existsSync(p));
/** En CI no hay GPU (render por software): el 3D arranca con la primera interacción. */
async function wake(page: import("playwright-core").Page) {
  await page.mouse.wheel(0, 1);
  await page.waitForFunction(() => document.documentElement.dataset.webgl === "si", null, { timeout: 30_000 });
}
const GL_ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

describe.skipIf(!existsSync("dist/index.html") || !CHROME)("e2e (requiere `npm run build`)", () => {
  let server: PreviewServer;
  let base: string;
  let browser: Browser;

  beforeAll(async () => {
    server = await preview({ preview: { port: 0, host: "127.0.0.1" }, logLevel: "silent" });
    base = server.resolvedUrls?.local[0] ?? "";
    browser = await chromium.launch({ executablePath: CHROME, args: GL_ARGS });
  });
  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((r) => server.httpServer.close(() => r()));
  });

  it("carga sin errores, con WebGL y sin violaciones WCAG A/AA", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base);
    // Antes de interactuar: el póster está visible y no se ha creado el 3D
    expect(await page.locator(".poster").isVisible()).toBe(true);
    await wake(page);
    await page.waitForTimeout(2000);
    const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("el configurador actualiza precio, descripción y URL, y exporta un GLB válido", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await page.goto(`${base}#configura`);
    await wake(page);
    await page.waitForTimeout(1500);
    await page.getByLabel("4 módulos · 240 cm").check();
    await page.getByLabel("Nogal").check();
    await page.getByLabel("Patas de acero negro").check();
    expect(new URL(page.url()).search).toBe("?m=4&f=nogal&b=patas");
    expect((await page.locator("#precio").textContent())?.replace(/\s/g, " ")).toBe("2490 €");
    expect(await page.locator("#descripcion").textContent()).toContain("4 módulos (240 cm)");

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Descargar modelo 3D" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("ritmo-4-modulos-nogal.glb");
    const buf = readFileSync((await download.path()) as string);
    expect(buf.subarray(0, 4).toString()).toBe("glTF");
    expect(buf.length).toBeGreaterThan(50_000);
    await expect.poll(() => page.locator("#estado").textContent()).toContain("Modelo descargado");

    // En escritorio la RA no está disponible: mensaje claro, sin errores
    await page.getByRole("button", { name: "Ver en tu espacio (RA)" }).click();
    await expect.poll(() => page.locator("#estado").textContent(), { timeout: 20_000 }).toMatch(/móvil/);
    await page.close();
  });

  it("en cualquier pantalla se ven a la vez todas las opciones, el precio y los botones", async () => {
    for (const viewport of [
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 820, height: 1180 },
      { width: 1440, height: 900 },
    ]) {
      const page = await browser.newPage({ viewport });
      await page.goto(base);
      await page.evaluate(() => document.getElementById("configura")?.scrollIntoView({ block: "end" }));
      const hidden = await page.evaluate(() => {
        const inside = (el: Element) => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
        };
        return [...document.querySelectorAll("#configurador .options label, #precio, #configurador .btn")]
          .filter((el) => !inside(el))
          .map((el) => el.textContent);
      });
      expect(hidden, `${viewport.width}×${viewport.height}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      await page.close();
    }
  });

  it("descargar justo después de elegir exporta la configuración elegida, no la transición", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await page.goto(`${base}#configura`);
    await wake(page);
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector<HTMLInputElement>('input[name="modules"][value="4"]')?.click());
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate(() => document.getElementById("descargar")?.click()),
    ]);
    const buf = readFileSync((await download.path()) as string);
    const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
    const xs = gltf.accessors
      .filter((a: { type: string; min?: number[] }) => a.type === "VEC3" && a.min)
      .flatMap((a: { min: number[]; max: number[] }) => [a.min[0], a.max[0]]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2.41, 1);
    await page.close();
  });

  it("abre una configuración compartida desde la URL", async () => {
    const page = await browser.newPage();
    await page.goto(`${base}?m=2&f=salvia&b=patas`);
    expect(await page.getByLabel("2 módulos · 120 cm").isChecked()).toBe(true);
    expect(await page.getByLabel("Lacado salvia").isChecked()).toBe(true);
    expect(await page.getByLabel("Patas de acero negro").isChecked()).toBe(true);
    // La portada muestra el diseño de referencia (igual que el póster); la base elegida, en el configurador
    await wake(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).__ritmo.base())).toBe("zocalo");
    await page.evaluate(() => document.getElementById("configura")?.scrollIntoView());
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as any).__ritmo.base())).toBe("patas");
    await page.close();
  });

  it("RA: en escritorio explica la limitación y con WebXR pide la sesión dentro del toque", async () => {
    const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await desk.goto(`${base}#configura`);
    await wake(desk);
    await desk.locator("#ver-ra").click();
    await expect.poll(() => desk.locator("#estado").textContent()).toMatch(/móviles compatibles/);
    await desk.close();

    // Navegador con WebXR simulado: la sesión debe pedirse con el gesto aún activo
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      const w = window as any;
      w.__xr = { calls: 0, activeAtCall: null };
      Object.defineProperty(navigator, "xr", {
        value: {
          isSessionSupported: async () => true,
          requestSession: () => {
            w.__xr.calls++;
            w.__xr.activeAtCall = navigator.userActivation?.isActive ?? null;
            return Promise.reject(new DOMException("simulado", "NotSupportedError"));
          },
        },
      });
    });
    const page = await ctx.newPage();
    await page.goto(`${base}?poster#configura`);
    await page.waitForFunction(() => (window as any).__ritmo, null, { timeout: 30_000 });
    await page.evaluate(() => document.getElementById("configura")?.scrollIntoView());
    await page.locator("#ver-ra").tap();
    await expect.poll(() => page.locator("#estado").textContent()).toMatch(/No se pudo iniciar/);
    const xr = await page.evaluate(() => (window as any).__xr);
    expect(xr.calls).toBe(1);
    expect(xr.activeAtCall).toBe(true);
    expect(await page.locator(".ra-overlay").count()).toBe(0);
    await ctx.close();
  });

  it("RA emulada: mide el suelo, no lo confunde con una mesa, corrige el mueble y sale limpiamente", async () => {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(readFileSync("node_modules/iwer/build/iwer.min.js", "utf8"));
    await page.addInitScript(() => {
      const w = window as any;
      const device = new w.IWER.XRDevice(w.IWER.metaQuest3);
      device.installRuntime({ polyfillLayers: false, forceInstall: true });
      device.stereoEnabled = false;
      w.dev = device;
      w.sim = { plane: null, moving: true };
      // Una persona a 1,5 m de altura que se balancea a los lados
      setInterval(() => {
        if (w.sim.moving) device.position.set(Math.sin(performance.now() / 500) * 0.25, 1.5, 1);
      }, 16);
      // El emulador no trae habitación: se simulan planos a la altura que diga la prueba (0 = altura inicial del móvil)
      w.XRSession.prototype.requestHitTestSource = async (o: any) => ({ type: o.entityTypes[0], cancel() {} });
      w.XRFrame.prototype.getHitTestResults = (s: any) => {
        const y = w.sim[s.type];
        if (y == null) return [];
        const p = { x: Math.random() - 0.5, y, z: -2 + Math.random() };
        return [{ getPose: () => ({ transform: new w.XRRigidTransform(p) }) }];
      };
    });
    await page.goto(`${base}?poster&ra-datos#configura`);
    await page.waitForFunction(() => (window as any).__ritmo, null, { timeout: 30_000 });
    const tilt = (a: number) =>
      page.evaluate((r) => (window as any).dev.quaternion.set(Math.sin(r / 2), 0, 0, Math.cos(r / 2)), a);
    const plane = (y: number | null) => page.evaluate((v) => ((window as any).sim.plane = v), y);
    await page.evaluate(() => document.getElementById("configura")?.scrollIntoView());
    await tilt(-0.8);
    await page.locator("#ver-ra").tap();
    const hint = (text: RegExp) =>
      expect.poll(() => page.locator(".ra-hint").textContent(), { timeout: 40_000 }).toMatch(text);
    const datos = (text: RegExp) =>
      expect.poll(() => page.locator(".ra-datos").textContent(), { timeout: 40_000 }).toMatch(text);
    await hint(/da un paso a cada lado/);
    // Solo se ve una mesa: termina aceptándola, pero tarda
    await plane(-0.75);
    await page.waitForTimeout(1200);
    await hint(/da un paso a cada lado/);
    await hint(/Toca la pantalla/);
    const trigger = (v: number) =>
      page.evaluate((n) => (window as any).dev.controllers.right.updateButtonValue("trigger", n), v);
    const tap = async () => {
      await trigger(1);
      await page.waitForTimeout(300);
      await trigger(0);
    };
    await tap();
    await hint(/Desliza para girarlo/);
    // Aparece el suelo de verdad: el mueble tiene que acabar en él
    await plane(-1.5);
    await datos(/móvil sobre el suelo: 1,[45]\d m\nmueble − suelo: -?0,0[0-2] m/);
    // Recolocar mide de nuevo; apuntar alto se explica
    await page.locator('[data-ra="recolocar"]').dispatchEvent("click");
    await hint(/Toca la pantalla/);
    await tilt(0);
    await hint(/Apunta más abajo/);
    await page.locator('[data-ra="salir"]').dispatchEvent("click");
    await expect.poll(() => page.locator(".ra-overlay, .ra-canvas").count()).toBe(0);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 150_000);

  it("cambiar solo la base se dibuja aunque no se mueva nada más", async () => {
    const page = await browser.newPage({ viewport: { width: 412, height: 860 } });
    await page.goto(`${base}?poster`);
    await page.waitForFunction(() => (window as any).__ritmo, null, { timeout: 30_000 });
    await page.evaluate(() => document.getElementById("configura")?.scrollIntoView());
    await page.waitForTimeout(6000); // la cámara llega con amortiguación
    const clip = { x: 0, y: 60, width: 412, height: 340 };
    const before = await page.screenshot({ clip });
    expect((await page.screenshot({ clip })).equals(before)).toBe(true);
    await page.evaluate(() => {
      document.querySelector<HTMLInputElement>('input[name="base"][value="patas"]')?.click();
      // El repintado que pide el clic puede gastarse antes de que cambie la base (depende de qué bucle corra
      // primero): se descarta a propósito para que el cambio tenga que dibujarse por sí mismo
      (window as any).__ritmo.stage.dirty = false;
    });
    await page.waitForTimeout(1500);
    expect((await page.screenshot({ clip })).equals(before)).toBe(false);
    await page.close();
  });

  it("bajar la calidad en marcha (sin sombras) no rompe el render", async () => {
    const page = await browser.newPage({ viewport: { width: 360, height: 720 } });
    const glErrors: string[] = [];
    page.on("console", (m) => {
      if (/GL_INVALID|WebGL: INVALID/i.test(m.text())) glErrors.push(m.text());
    });
    await page.goto(`${base}?poster`);
    await page.waitForFunction(() => (window as any).__ritmo, null, { timeout: 30_000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => (window as any).__ritmo.setQuality("baja"));
    await page.mouse.wheel(0, 40);
    await page.waitForTimeout(1000);
    expect(glErrors).toEqual([]);
    await page.close();
  });

  it("el caso de estudio carga sin errores, cabe en móvil y no tiene violaciones WCAG A/AA", async () => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 360, height: 740 },
    ]) {
      const ctx = await browser.newContext({ viewport });
      const page = await ctx.newPage();
      const failed: string[] = [];
      page.on("response", (r) => r.status() >= 400 && failed.push(r.url()));
      page.on("pageerror", (e) => failed.push(e.message));
      await page.goto(`${base}caso/`);
      await page.evaluate(() => {
        for (const i of document.images) i.loading = "eager";
        return Promise.all([...document.images].map((i) => i.decode()));
      });
      expect(failed).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      expect(await page.locator("video source").getAttribute("src")).toMatch(/\.mp4$/);
      const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
      await ctx.close();
    }
  });

  it("con movimiento reducido no hay scroll suave ni animaciones y sigue siendo accesible", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(base);
    await wake(page);
    expect(await page.evaluate(() => (window as unknown as { __ritmo: { lenis: unknown } }).__ritmo.lenis)).toBeNull();
    const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    await ctx.close();
  });

  it("sin WebGL muestra el póster y explica la limitación", async () => {
    const noGl = await chromium.launch({
      executablePath: CHROME,
      args: ["--no-sandbox", "--disable-webgl", "--disable-webgl2"],
    });
    const page = await noGl.newPage();
    await page.goto(base);
    expect(await page.evaluate(() => document.documentElement.dataset.webgl)).toBe("no");
    expect(await page.locator(".poster").isVisible()).toBe(true);
    await page.getByRole("button", { name: "Descargar modelo 3D" }).click();
    expect(await page.locator("#estado").textContent()).toContain("no puede mostrar el modelo 3D");
    await noGl.close();
  });
});
