import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { aimAtFloor, FloorFinder } from "../src/ar/suelo";
import { DEFAULT_CONFIG, heightCm, parseConfig, priceOf, serializeConfig, widthCm } from "../src/config/state";
import { createFlutedGeometry, Sideboard } from "../src/model/sideboard";
import { buildKeyframes, snappedStateAt, stateAt } from "../src/story/keyframes";
import {
  BESIDE_TEXT,
  clearOfText,
  fitBesidePanel,
  INNER,
  POSES,
  type SceneState,
  SECTION_ORDER,
} from "../src/story/poses";
import { brand } from "../src/theme/brand";

// Contraste WCAG 2.x
function lum(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

describe("paleta accesible", () => {
  const c = brand.colors;
  it("texto principal tinta sobre papel > 15:1", () => expect(contrast(c.ink, c.paper)).toBeGreaterThan(15));
  it("texto secundario sobre papel ≥ 4,5:1", () => expect(contrast(c.muted, c.paper)).toBeGreaterThanOrEqual(4.5));
  it("botón: papel sobre acento ≥ 4,5:1", () => expect(contrast(c.paper, c.accent)).toBeGreaterThanOrEqual(4.5));
});

describe("configuración en la URL", () => {
  it("lee valores válidos", () => {
    expect(parseConfig("?m=4&f=nogal&b=patas")).toEqual({ modules: 4, finish: "nogal", base: "patas" });
  });
  it("ignora valores inválidos o inyectados", () => {
    expect(parseConfig("?m=9&f=<script>&b=x")).toEqual(DEFAULT_CONFIG);
    expect(parseConfig("")).toEqual(DEFAULT_CONFIG);
  });
  it("ida y vuelta", () => {
    const c = { modules: 2, finish: "salvia", base: "patas" } as const;
    expect(parseConfig(serializeConfig(c))).toEqual(c);
  });
});

describe("precio y medidas", () => {
  it("precios orientativos coherentes y redondeados a la decena", () => {
    expect(priceOf({ modules: 3, finish: "roble", base: "zocalo" })).toBe(1690);
    expect(priceOf({ modules: 2, finish: "roble", base: "zocalo" })).toBe(1290);
    expect(priceOf({ modules: 4, finish: "nogal", base: "patas" })).toBe(2490);
    for (const p of [priceOf({ modules: 4, finish: "salvia", base: "patas" })]) expect(p % 10).toBe(0);
  });
  it("medidas coinciden con la ficha técnica", () => {
    expect([2, 3, 4].map((m) => widthCm({ modules: m as 2 | 3 | 4 }))).toEqual([120, 180, 240]);
    expect(heightCm({ base: "zocalo" })).toBe(75);
    expect(heightCm({ base: "patas" })).toBe(83);
  });
});

describe("modelo paramétrico", () => {
  const mats = { wood: new THREE.MeshStandardMaterial(), steel: new THREE.MeshStandardMaterial() };
  const sb = new Sideboard(mats, brand.dimensions);
  /** Caja de las piezas visibles (Box3.setFromObject también cuenta las ocultas). */
  const bbox = () => {
    sb.group.updateMatrixWorld(true);
    const box = new THREE.Box3();
    sb.group.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) box.union(new THREE.Box3().setFromObject(m, true));
    });
    return box;
  };

  it("el ancho real coincide con el número de módulos (más el vuelo de la tapa)", () => {
    for (const m of [2, 3, 4]) {
      sb.setModules(m);
      sb.setExplode(0);
      const size = bbox().getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(m * 0.6 + 0.012, 2);
    }
  });
  it("la altura coincide con la ficha (zócalo y patas)", () => {
    sb.setModules(3);
    sb.setBase("zocalo");
    expect(bbox().max.y).toBeCloseTo(0.745, 2);
    sb.setBase("patas");
    expect(bbox().max.y).toBeCloseTo(0.825, 2);
    expect(bbox().min.y).toBeCloseTo(0, 2);
    sb.setBase("zocalo");
  });
  it("el despiece separa la tapa y adelanta las puertas", () => {
    sb.setExplode(0);
    const closed = bbox();
    sb.setExplode(1);
    const open = bbox();
    expect(open.max.y).toBeGreaterThan(closed.max.y + 0.2);
    expect(open.max.z).toBeGreaterThan(closed.max.z + 0.25);
    sb.setExplode(0);
  });
  it("el estado continuo de módulos crece desde el borde (sin huecos)", () => {
    sb.setModules(3.5);
    const size = bbox().getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(3.5 * 0.6 + 0.012, 2);
  });
  it("la exportación contiene solo piezas visibles y sin despiece", () => {
    sb.setModules(2);
    sb.setExplode(1);
    const snap = sb.exportSnapshot();
    const size = new THREE.Box3().setFromObject(snap).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(1.212, 2);
    expect(size.y).toBeCloseTo(0.745, 2);
    expect(snap.children.some((c) => c.name.startsWith("pata"))).toBe(false);
  });
  it("el acanalado tiene 48 estrías con normales unitarias", () => {
    const g = createFlutedGeometry(0.6, 0.6, 48);
    const n = g.getAttribute("normal");
    for (let i = 0; i < n.count; i += 37) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 5);
    }
    expect(g.getAttribute("position").count).toBe((48 * 8 + 1) * 2);
  });
});

describe("narrativa", () => {
  const vh = 900;
  let top = 0;
  const boxes = SECTION_ORDER.map((id) => {
    const h = id === "materia" || id === "modular" ? vh * 2.2 : vh;
    const b = { id, top, height: h };
    top += h;
    return b;
  });
  const frames = buildKeyframes(boxes, vh);

  it("empieza en la pose de revelación y llega a cada sección", () => {
    expect(stateAt(frames, 0).state).toEqual(POSES.revelacion);
    for (const f of frames) expect(snappedStateAt(frames, f.y).section).toBe(f.section);
  });
  it("las secciones altas recorren los tres acabados y crecen de 2 a 4 módulos", () => {
    const materia = frames.filter((f) => f.section === "materia");
    expect(materia.map((f) => f.state.finish)).toEqual([0, 2]);
    const modular = frames.filter((f) => f.section === "modular");
    expect(modular.map((f) => f.state.modules)).toEqual([2, 4]);
  });
  it("los fotogramas están ordenados y la interpolación es continua", () => {
    for (let i = 1; i < frames.length; i++)
      expect((frames[i] as { y: number }).y).toBeGreaterThan((frames[i - 1] as { y: number }).y);
    const a = stateAt(frames, 1000).state.pz;
    const b = stateAt(frames, 1001).state.pz;
    expect(Math.abs(a - b)).toBeLessThan(0.01);
  });
});

describe("modelos pregenerados para la RA", () => {
  it("existen los 18 GLB y 18 USDZ (ejecuta scripts/export-models.mjs si falla)", async () => {
    const { existsSync } = await import("node:fs");
    const missing: string[] = [];
    for (const m of [2, 3, 4])
      for (const f of ["roble", "nogal", "salvia"])
        for (const b of ["zocalo", "patas"])
          for (const ext of ["glb", "usdz"]) {
            const file = `public/models/ritmo-${m}-${f}-${b}.${ext}`;
            if (!existsSync(file)) missing.push(file);
          }
    expect(missing).toEqual([]);
  });
});

describe("RA nativa", () => {
  it("el intent de Scene Viewer apunta al modelo publicado y vuelve a la página si falla", async () => {
    (globalThis as any).location ??= { href: "https://asiermm01.github.io/lanzamiento-3d/" };
    const { sceneViewerIntent } = await import("../src/config/ar");
    const url = sceneViewerIntent(
      { modules: 4, finish: "salvia", base: "patas" },
      "Ritmo",
      "https://asiermm01.github.io/lanzamiento-3d/?m=4#configura",
    );
    expect(url.startsWith("intent://arvr.google.com/scene-viewer/1.0?")).toBe(true);
    expect(decodeURIComponent(url)).toContain("models/ritmo-4-salvia-patas.glb");
    expect(url).toContain("mode=ar_preferred");
    expect(url).toContain("package=com.google.android.googlequicksearchbox");
    expect(decodeURIComponent(url)).toContain("lanzamiento-3d/?m=4#ra-no-disponible");
    expect(url.endsWith(";end;")).toBe(true);
  });
});

describe("encuadre del configurador", () => {
  it("el mueble cabe entero a la derecha del panel con 2, 3 y 4 módulos", () => {
    for (const [w, h] of [
      [1280, 720],
      [1440, 900],
      [1920, 1080],
      [1024, 768],
    ] as const) {
      const textRight = (Math.min(56, w * 0.04) + 510) / w;
      for (const m of [2, 3, 4]) {
        const width = m * brand.dimensions.moduleWidth;
        const s = fitBesidePanel({ ...(POSES.configura as SceneState) }, width, w / h, textRight);
        const cam = new THREE.PerspectiveCamera(s.fov, w / h, 0.1, 60);
        const target = new THREE.Vector3(s.tx + s.shift, s.ty, s.tz);
        cam.position.set(target.x + s.px - s.tx, s.py, s.pz);
        cam.lookAt(target);
        cam.updateMatrixWorld(true);
        const xs = [-1, 1].flatMap((side) =>
          [-0.225, 0.225].flatMap((z) =>
            [0, 0.83].map((y) => new THREE.Vector3((side * width) / 2, y, z).project(cam).x),
          ),
        );
        const label = `${w}×${h}, ${m} módulos`;
        expect(Math.min(...xs), label).toBeGreaterThan(textRight * 2 - 1);
        expect(Math.max(...xs), label).toBeLessThan(1);
      }
    }
  });
});

describe("el mueble no queda detrás del texto", () => {
  const project = (s: SceneState, aspect: number) => {
    const cam = new THREE.PerspectiveCamera(s.fov, aspect, 0.1, 60);
    const target = new THREE.Vector3(s.tx + s.shift, s.ty, s.tz);
    cam.position.set(target.x + s.px - s.tx, s.py, s.pz);
    cam.lookAt(target);
    cam.updateMatrixWorld(true);
    const half = (s.modules * brand.dimensions.moduleWidth) / 2;
    return [-half, half].flatMap((x) =>
      [-0.225, 0.225 + 0.3 * s.explode].flatMap((z) =>
        [0, 0.75 + 0.24 * s.explode].map((y) => new THREE.Vector3(x, y, z).project(cam).x),
      ),
    );
  };
  it("en todas las secciones con texto al lado y tamaños de pantalla habituales", () => {
    for (const [w, h] of [
      [1024, 768],
      [1280, 720],
      [1440, 900],
      [1920, 1080],
      [2560, 1080],
    ] as const) {
      const textRight = (Math.min(56, w * 0.04) + 510) / w;
      for (const id of BESIDE_TEXT)
        for (const pose of [POSES[id] as SceneState, { ...(POSES[id] as SceneState), ...INNER[id] }]) {
          const xs = project(clearOfText(pose, w / h, textRight), w / h);
          expect(Math.min(...xs), `${id} ${w}×${h}`).toBeGreaterThan(textRight * 2 - 1);
          expect(Math.max(...xs), `${id} ${w}×${h}`).toBeLessThan(1);
        }
    }
  });
  it("si la pose ya cabe, no la toca", () => {
    const pose = POSES.oficio as SceneState;
    expect(clearOfText(pose, 16 / 9, 0.1)).toBe(pose);
  });
});

describe("RA: búsqueda del suelo", () => {
  const CAM = 1.4;
  it("un plano horizontal fija el suelo en pocas lecturas; paredes y mesas no", () => {
    const f = new FloorFinder();
    for (let i = 0; i < 20; i++) f.addPlane(0.4, 0.05, CAM); // pared
    for (let i = 0; i < 20; i++) f.addPlane(1.1, 1, CAM); // demasiado cerca del móvil
    expect(f.level).toBeNull();
    for (let i = 0; i < 3; i++) f.addPlane(0, 1, CAM);
    expect(f.level).toBeCloseTo(0);
    expect(f.firm).toBe(true);
    for (let i = 0; i < 10; i++) f.addPlane(0.72, 1, CAM); // mesa de paso
    expect(f.level).toBeCloseTo(0);
  });

  it("si primero ve una mesa, baja al suelo en cuanto aparece", () => {
    const f = new FloorFinder();
    for (let i = 0; i < 5; i++) f.addPlane(0.72, 1, CAM);
    for (let i = 0; i < 3; i++) f.addPlane(0, 1, CAM);
    expect(f.level).toBeCloseTo(0);
  });

  it("sin planos, los puntos que coinciden dan un nivel provisional que luego corrige el plano", () => {
    const f = new FloorFinder();
    for (let i = 0; i < 13; i++) f.addPoint(0.3 + i * 0.05, CAM); // ruido disperso
    expect(f.level).toBeNull();
    for (let i = 0; i < 20; i++) f.addPoint(0.05 + (i % 5) * 0.01, CAM);
    expect(f.level).toBeCloseTo(0.07, 1);
    expect(f.firm).toBe(false);
    for (let i = 0; i < 3; i++) f.addPlane(0, 1, CAM);
    expect(f.level).toBeCloseTo(0);
  });

  it("el anillo sigue a la cámara sobre el suelo y se oculta si se apunta alto o lejos", () => {
    const o = { x: 1, y: 1.4, z: 0 };
    expect(aimAtFloor(o, { x: 0, y: -0.7, z: -0.7 }, 0)?.z).toBeCloseTo(-1.4);
    expect(aimAtFloor(o, { x: 0, y: 0.2, z: -1 }, 0)).toBeNull();
    expect(aimAtFloor(o, { x: 0, y: -0.1, z: -1 }, 0)).toBeNull();
  });
});
