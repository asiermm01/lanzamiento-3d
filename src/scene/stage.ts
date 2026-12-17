import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createGrainTexture, createSteelMaterial, createWoodMaterial, type WoodMaterial } from "../model/materials";
import { Sideboard } from "../model/sideboard";
import { brand } from "../theme/brand";

export interface Pose {
  pos: [number, number, number];
  target: [number, number, number];
  fov?: number;
}

/** Proporción con la que se genera public/poster-movil.jpg (scripts/poster.mjs). */
export const POSTER_MOBILE_ASPECT = 430 / 932;

/** Hasta esta proporción el texto va debajo del mueble (misma cifra en styles.css y en el póster de index.html). */
export const PORTRAIT_ASPECT = 1.05;

/** Escena, cámara, luces y bucle de render bajo demanda con calidad adaptativa. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
  readonly target = new THREE.Vector3(0, 0.45, 0);
  readonly key: THREE.DirectionalLight;
  readonly wood: WoodMaterial;
  readonly sideboard: Sideboard;
  /** Rotación del mueble (configurador). */
  readonly pivot = new THREE.Group();
  private dirty = true;
  private running = false;
  private quality: "alta" | "media" | "baja" = "alta";
  private frameTimes: number[] = [];
  /** false en el modo de captura (?poster): el reloj simulado no debe bajar la calidad. */
  adaptive = true;
  onQualityChange?: (q: "alta" | "media" | "baja") => void;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.4;
    pmrem.dispose();

    // Luz rasante cálida (clave) + relleno suave
    this.key = new THREE.DirectionalLight("#ffdcb0", 3.4);
    this.key.position.set(-2.8, 1.7, 1.1);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.left = -3.5;
    this.key.shadow.camera.right = 3.5;
    this.key.shadow.camera.top = 3;
    this.key.shadow.camera.bottom = -2;
    this.key.shadow.camera.far = 12;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 6;
    this.scene.add(this.key, new THREE.HemisphereLight("#fff6ea", "#bfae98", 0.45));

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.18 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.wood = createWoodMaterial(createGrainTexture());
    this.wood.set("roble");
    this.sideboard = new Sideboard({ wood: this.wood.material, steel: createSteelMaterial() }, brand.dimensions);
    this.pivot.add(this.sideboard.group);
    this.scene.add(this.pivot);

    this.resize();
    // En táctil, la barra del navegador cambia el alto al hacer scroll: solo se reajusta si cambia el ancho
    let lastW = window.innerWidth;
    window.addEventListener("resize", () => {
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (touch && window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      this.resize();
    });
    document.addEventListener("visibilitychange", () => (document.hidden ? this.stop() : this.start()));
  }

  invalidate() {
    this.dirty = true;
  }

  setPose(p: Pose) {
    this.camera.position.set(...p.pos);
    this.target.set(...p.target);
    if (p.fov && p.fov !== this.camera.fov) {
      this.camera.fov = p.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.target);
    this.dirty = true;
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // En vertical se mantiene constante el campo de visión HORIZONTAL (igual que al generar el póster
    // móvil a 430×932 con zoom 0,5): así el póster recortado con object-fit: cover coincide con el 3D
    // en cualquier móvil y el relevo póster → 3D no tiene saltos.
    const aspect = w / h;
    this.camera.zoom = aspect <= PORTRAIT_ASPECT ? (aspect * 0.5) / POSTER_MOBILE_ASPECT : 1;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      if (!this.dirty) {
        last = now;
        return;
      }
      this.dirty = false;
      this.camera.lookAt(this.target);
      this.renderer.render(this.scene, this.camera);
      this.measure(now - last);
      last = now;
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  /** Mide fps solo mientras hay animación y baja la calidad si no se llega. */
  private measure(dt: number) {
    if (!this.adaptive || dt <= 0 || dt > 250) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 10) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const fps = 1000 / avg;
    // Objetivo: fluidez. Por debajo de 45 fps baja a media; por debajo de 30, a baja.
    if (this.quality === "alta" && fps < 45) this.setQuality("media");
    else if (this.quality === "media" && fps < 30) this.setQuality("baja");
  }

  setQuality(q: "alta" | "media" | "baja") {
    this.quality = q;
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(q === "alta" ? dpr : q === "media" ? Math.min(dpr, 1.25) : 1);
    this.key.shadow.mapSize.set(q === "alta" ? 2048 : 1024, q === "alta" ? 2048 : 1024);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    const shadows = q !== "baja";
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      // Los shaders se compilan con o sin sombras: hay que recompilarlos al cambiar,
      // o los materiales siguen leyendo un mapa de sombras que ya no existe y el mueble desaparece.
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
      });
    }
    this.resize();
    this.onQualityChange?.(q);
  }

  renderNow() {
    this.camera.lookAt(this.target);
    this.renderer.render(this.scene, this.camera);
  }
}

/** true si WebGL se dibuja por CPU (SwiftShader, llvmpipe…): equipos sin aceleración gráfica real. */
export function isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
}

/** Comprobación previa y barata (sin compilar shaders) de si la GPU es por software. */
export function probeSoftwareGpu(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
