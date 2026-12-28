import * as THREE from "three";
import { brand, type FinishId } from "../theme/brand";

/**
 * Materiales para la RA. Junto a muebles de verdad se nota lo que en la web pasa desapercibido:
 * aquí la veta va a escala real, sigue el largo de cada pieza, cambia de una a otra y las
 * estrías se oscurecen en el fondo.
 */
const TILE_W = 0.5; // metros que cubre la textura a lo ancho y a lo largo de la veta
const TILE_H = 1.2;

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi));
  const a = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
  const b = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
  return a * (1 - v) + b * v;
}

function canvasTexture(w: number, h: number, data: Uint8ClampedArray<ArrayBuffer>, srgb: boolean) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  (c.getContext("2d") as CanvasRenderingContext2D).putImageData(new ImageData(data, w, h), 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.MirroredRepeatWrapping;
  t.wrapT = THREE.MirroredRepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Color y relieve de la madera: anillos deformados (aguas), fibra fina y poro alargado. */
export function createArWood(finish: FinishId, w = 512, h = 1024): THREE.MeshStandardMaterial {
  const f = brand.finishes[finish];
  const base = new THREE.Color(f.base).convertLinearToSRGB();
  const dark = new THREE.Color(f.grain).convertLinearToSRGB();
  // La luz de interior satura los tonos miel: se parte de una madera algo más apagada
  for (const c of [base, dark]) {
    const gray = (c.r + c.g + c.b) / 3;
    c.lerp(new THREE.Color(gray, gray, gray), 0.16);
  }
  const color = new Uint8ClampedArray(w * h * 4);
  const relief = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const warp = noise(u * 3, v * 1.6) + 0.35 * noise(u * 9 + 7, v * 4);
      const ring = 0.5 + 0.5 * Math.sin((u * 7 + warp * 3.2) * Math.PI * 2);
      const fiber = noise(u * 190, v * 7);
      const pore = noise(u * 260 + 31, v * 26) > 0.8 ? 1 : 0;
      const tone = noise(u * 2 + 11, v * 1.2 + 5) - 0.5;
      const mark = (0.75 * ring ** 3 + 0.4 * fiber + 0.45 * pore * (0.4 + ring)) * f.grainStrength;
      const light = 1 + (tone * 0.16 + (fiber - 0.5) * 0.08) * f.grainStrength;
      const i = (y * w + x) * 4;
      color[i] = (base.r + (dark.r - base.r) * mark) * light * 255;
      color[i + 1] = (base.g + (dark.g - base.g) * mark) * light * 255;
      color[i + 2] = (base.b + (dark.b - base.b) * mark) * light * 255;
      const height = 200 - (pore * 90 + fiber * 40 + ring * 20) * f.grainStrength;
      relief[i] = relief[i + 1] = relief[i + 2] = height;
      color[i + 3] = relief[i + 3] = 255;
    }
  }
  return new THREE.MeshStandardMaterial({
    map: canvasTexture(w, h, color, true),
    bumpMap: canvasTexture(w, h, relief, false),
    bumpScale: 0.6 * f.grainStrength,
    roughness: f.roughness,
    vertexColors: true,
  });
}

/**
 * Variante para el frente acanalado. Cuando una estría ocupa menos de unos píxeles, su relieve y su
 * sombra se sustituyen poco a poco por la media: sin esto, de lejos centellean y hacen aguas.
 */
function fluteMaterial(wood: THREE.MeshStandardMaterial) {
  const m = wood.clone();
  m.bumpMap = null;
  m.roughness = Math.min(1, wood.roughness + 0.12);
  const pitch = brand.dimensions.moduleWidth / brand.dimensions.flutesPerModule;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFront;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFront = normalMatrix * vec3(0.0, 0.0, 1.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFront;")
      .replace(
        "#include <color_fragment>",
        `float far = smoothstep(0.3, 0.7, fwidth(vMapUv.x) * ${(TILE_W / pitch).toFixed(3)});
        diffuseColor.rgb *= mix(vColor.rgb, vec3(0.86), far);`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\nnormal = normalize(mix(normal, normalize(vFront), far));",
      );
  };
  return m;
}

/** Piezas cuya veta corre a lo largo del mueble; en el resto corre en vertical. */
const HORIZONTAL = new Set(["tapa", "zocalo", "balda", "fondo-inferior"]);

function mapGrain(source: THREE.BufferGeometry, name: string, seed: number) {
  const g = source.index ? source.toNonIndexed() : source;
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const shade = new Float32Array(pos.count * 3).fill(1);
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  const along = HORIZONTAL.has(name) ? "x" : "y";
  const du = hash(seed, 3) * 4;
  const dv = hash(seed, 9) * 4;
  const fluted = name === "acanalado";
  g.computeBoundingBox();
  const box = g.boundingBox as THREE.Box3;
  for (let i = 0; i < pos.count; i += 3) {
    for (let k = 0; k < 3; k++) (p[k] as THREE.Vector3).fromBufferAttribute(pos, i + k);
    n.subVectors(p[1], p[0]).cross(e.subVectors(p[2], p[0]));
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const q = p[k] as THREE.Vector3;
      let across: number;
      let length: number;
      if (fluted || (az >= ax && az >= ay)) [across, length] = along === "x" ? [q.y, q.x] : [q.x, q.y];
      else if (ay >= ax) [across, length] = along === "x" ? [q.z, q.x] : [q.x, q.z];
      else [across, length] = along === "x" ? [q.y, q.z] : [q.z, q.y];
      uv[(i + k) * 2] = across / TILE_W + du;
      uv[(i + k) * 2 + 1] = length / TILE_H + dv;
      if (fluted) {
        const t = (q.z - box.min.z) / Math.max(box.max.z - box.min.z, 1e-6);
        shade.fill(0.56 + 0.44 * Math.sqrt(t), (i + k) * 3, (i + k) * 3 + 3);
      }
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  return g;
}

/** Viste una copia del mueble (la de exportSnapshot) para la RA. Devuelve cómo liberar la memoria. */
export function dressForAr(model: THREE.Object3D, finish: FinishId): () => void {
  const wood = createArWood(finish);
  const flutes = fluteMaterial(wood);
  const geometries: THREE.BufferGeometry[] = [];
  let i = 0;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (!mesh.name.startsWith("pata-")) {
      const old = mesh.geometry;
      mesh.geometry = mapGrain(old, mesh.name, ++i);
      if (mesh.geometry !== old) old.dispose();
      mesh.material = mesh.name === "acanalado" ? flutes : wood;
    }
    geometries.push(mesh.geometry);
  });
  return () => {
    for (const g of geometries) g.dispose();
    wood.map?.dispose();
    wood.bumpMap?.dispose();
    wood.dispose();
    flutes.dispose();
  };
}
