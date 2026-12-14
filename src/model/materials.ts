import * as THREE from "three";
import { brand, type FinishId } from "../theme/brand";

/** PRNG determinista (mulberry32) para que la veta sea siempre igual. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Textura de veta en escala de grises generada en un canvas (sin imágenes externas: 0 €, sin licencias).
 * La veta corre en vertical (eje v), que coincide con la altura de puertas y laterales.
 */
export function createGrainTexture(size = 512): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size * 2;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const r = rng(7);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 260; i++) {
    const x0 = r() * size;
    const amp = 2 + r() * 10;
    const freq = 0.002 + r() * 0.01;
    const phase = r() * Math.PI * 2;
    ctx.strokeStyle = `rgba(0,0,0,${0.03 + r() * 0.12})`;
    ctx.lineWidth = 0.5 + r() * 2.5;
    ctx.beginPath();
    for (let y = 0; y <= c.height; y += 8) {
      const x = x0 + Math.sin(y * freq + phase) * amp + Math.sin(y * freq * 3.1) * amp * 0.25;
      if (y === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // poro fino
  for (let i = 0; i < 3500; i++) {
    ctx.fillStyle = `rgba(0,0,0,${r() * 0.08})`;
    ctx.fillRect(r() * size, r() * c.height, 1, 2 + r() * 6);
  }
  const t = new THREE.CanvasTexture(c);
  // Al exportar a GLB, la veta (en escala de grises) se guarda como JPEG: mucho más ligera que PNG
  t.userData.mimeType = "image/jpeg";
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface WoodMaterial {
  material: THREE.MeshPhysicalMaterial;
  /** Mezcla continua entre acabados: from → to con t∈[0,1]. */
  blend(from: FinishId, to: FinishId, t: number): void;
  set(f: FinishId): void;
}

export function createWoodMaterial(grain: THREE.Texture): WoodMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    map: grain,
    roughness: 0.6,
    clearcoat: 0.05,
    clearcoatRoughness: 0.4,
  });
  const ca = new THREE.Color();
  const cb = new THREE.Color();
  const blend = (from: FinishId, to: FinishId, t: number) => {
    const a = brand.finishes[from];
    const b = brand.finishes[to];
    // El color multiplica la textura: tono base, más claro cuanto menos se marca la veta
    ca.set(a.base).lerp(new THREE.Color("#ffffff"), 0.1 * (1 - a.grainStrength));
    cb.set(b.base).lerp(new THREE.Color("#ffffff"), 0.1 * (1 - b.grainStrength));
    material.color.copy(ca.lerp(cb, t));
    material.roughness = THREE.MathUtils.lerp(a.roughness, b.roughness, t);
    material.clearcoat = THREE.MathUtils.lerp(a.clearcoat, b.clearcoat, t);
    const strength = THREE.MathUtils.lerp(a.grainStrength, b.grainStrength, t);
    setGrainStrength(material, strength);
  };
  return { material, blend, set: (f) => blend(f, f, 1) };
}

/** Controla cuánto se marca la veta mediante un uniform inyectado en el shader. */
function setGrainStrength(m: THREE.MeshPhysicalMaterial, s: number) {
  if (!m.userData.grainUniform) {
    m.userData.grainUniform = { value: s };
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGrain = m.userData.grainUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uGrain;")
        .replace(
          "#include <map_fragment>",
          `#ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D( map, vMapUv );
            sampledDiffuseColor.rgb = mix( vec3(1.0), sampledDiffuseColor.rgb, uGrain );
            diffuseColor *= sampledDiffuseColor;
          #endif`,
        );
    };
    m.needsUpdate = true;
  }
  m.userData.grainUniform.value = s;
}

export function createSteelMaterial() {
  return new THREE.MeshStandardMaterial({ color: "#1c1b1a", metalness: 0.85, roughness: 0.38 });
}
