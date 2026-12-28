import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { BaseId } from "../theme/brand";

export interface SideboardMaterials {
  wood: THREE.Material;
  steel: THREE.Material;
}

export interface SideboardDims {
  moduleWidth: number;
  depth: number;
  bodyHeight: number;
  plinthHeight: number;
  legHeight: number;
  flutesPerModule: number;
}

const PANEL = 0.018; // grosor de tablero
const TOP_T = 0.025; // grosor de la tapa
const DOOR_T = 0.02; // grosor de puerta
const FLUTE_D = 0.0035; // profundidad del acanalado
const MAX_MODULES = 4;
const TYPICAL_LENGTH = 1.8; // tapa y zócalo se estiran con los módulos: la veta se calcula para tres

/**
 * Superficie acanalada con normales analíticas (sin facetas). Cada estría es media onda |sin|.
 * Ocupa x∈[-w/2, w/2], y∈[0, h]; la cresta queda en z = 0 y el valle en z = -FLUTE_D.
 */
export function createFlutedGeometry(w: number, h: number, flutes: number, segPerFlute = 8) {
  const cols = flutes * segPerFlute + 1;
  const pos = new Float32Array(cols * 2 * 3);
  const nor = new Float32Array(cols * 2 * 3);
  const uv = new Float32Array(cols * 2 * 2);
  const pitch = w / flutes;
  for (let i = 0; i < cols; i++) {
    const x = -w / 2 + (i / (cols - 1)) * w;
    const phase = (((x + w / 2) / pitch) % 1) * Math.PI;
    const z = -FLUTE_D + FLUTE_D * Math.sin(phase);
    // derivada dz/dx para la normal
    const dzdx = FLUTE_D * Math.cos(phase) * (Math.PI / pitch);
    const n = new THREE.Vector3(-dzdx, 0, 1).normalize();
    for (let r = 0; r < 2; r++) {
      const k = i * 2 + r;
      pos.set([x, r * h, z], k * 3);
      nor.set([n.x, n.y, n.z], k * 3);
      uv.set([i / (cols - 1), r], k * 2);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < cols - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * Gira la veta para que corra a lo largo del mueble (eje x). La textura mide lo mismo a lo ancho que
 * medio metro de tablero; con las UV de serie la veta de tapa y zócalo salía cruzada y estirada.
 */
function grainAlongX<T extends THREE.BufferGeometry>(g: T, length: number, scale: THREE.Vector3): T {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * scale.x;
    const y = pos.getY(i) * scale.y;
    const z = pos.getZ(i) * scale.z;
    const top = Math.abs(nor.getY(i)) > 0.6;
    const side = Math.abs(nor.getX(i)) > 0.6;
    uv.setXY(i, (top ? z : y) / 0.5 + 0.31, (side ? z : x * length) / 1.2 + 0.17);
  }
  return g;
}

interface ModuleParts {
  group: THREE.Group;
  door: THREE.Group;
  shelf: THREE.Mesh;
}

/** Aparador paramétrico: módulos continuos (2–4), despiece 0–1 y base intercambiable. */
export class Sideboard {
  readonly group = new THREE.Group();
  private modules: ModuleParts[] = [];
  private top: THREE.Mesh;
  private plinth: THREE.Mesh;
  private legs = new THREE.Group();
  private legMeshes: THREE.Mesh[] = [];
  private moduleValue = 3;
  private explodeValue = 0;
  private baseType: BaseId = "zocalo";

  constructor(
    private mats: SideboardMaterials,
    readonly dims: SideboardDims,
  ) {
    this.group.name = "aparador";
    const { moduleWidth: W, depth: D, bodyHeight: H } = dims;

    for (let i = 0; i < MAX_MODULES; i++) this.modules.push(this.buildModule(W, D, H));
    for (const m of this.modules) this.group.add(m.group);

    this.top = new THREE.Mesh(
      grainAlongX(new RoundedBoxGeometry(1, TOP_T, D + 0.012, 2, 0.005), TYPICAL_LENGTH, new THREE.Vector3(1, 1, 1)),
      mats.wood,
    );
    this.top.name = "tapa";
    this.plinth = new THREE.Mesh(
      grainAlongX(new THREE.BoxGeometry(1, 1, D - 0.07), TYPICAL_LENGTH, new THREE.Vector3(1, dims.plinthHeight, 1)),
      mats.wood,
    );
    this.plinth.name = "zocalo";
    const legGeo = new THREE.CylinderGeometry(0.011, 0.009, 1, 16);
    for (let i = 0; i < 4; i++) {
      const leg = new THREE.Mesh(legGeo, mats.steel);
      leg.name = `pata-${i}`;
      this.legMeshes.push(leg);
      this.legs.add(leg);
    }
    this.legs.name = "patas";
    this.group.add(this.top, this.plinth, this.legs);
    for (const o of this.allMeshes()) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
    this.layout();
  }

  private buildModule(W: number, D: number, H: number): ModuleParts {
    const g = new THREE.Group();
    g.name = "modulo";
    const wood = this.mats.wood;
    const panel = (w: number, h: number, d: number, x: number, y: number, z: number, name: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood);
      m.position.set(x, y, z);
      m.name = name;
      g.add(m);
      return m;
    };
    const innerD = D - DOOR_T;
    const zBody = -DOOR_T / 2; // la caja queda detrás de la puerta
    panel(PANEL, H, innerD, -W / 2 + PANEL / 2, H / 2, zBody, "lateral-izq");
    panel(PANEL, H, innerD, W / 2 - PANEL / 2, H / 2, zBody, "lateral-der");
    panel(W, PANEL, innerD, 0, PANEL / 2, zBody, "fondo-inferior");
    panel(W - 2 * PANEL, H - PANEL, PANEL, 0, H / 2, zBody - innerD / 2 + PANEL / 2, "trasera");
    const shelf = panel(W - 2 * PANEL - 0.002, PANEL, innerD - 0.03, 0, H * 0.52, zBody + 0.005, "balda");

    // Puerta: tablero + superficie acanalada delante
    const door = new THREE.Group();
    door.name = "puerta";
    const dw = W - 0.004;
    const dh = H - 0.006;
    const board = new THREE.Mesh(new THREE.BoxGeometry(dw, dh, DOOR_T - FLUTE_D), wood);
    board.position.set(0, dh / 2, (DOOR_T - FLUTE_D) / 2);
    const fluted = new THREE.Mesh(createFlutedGeometry(dw, dh, this.dims.flutesPerModule), wood);
    fluted.position.set(0, 0, DOOR_T);
    fluted.name = "acanalado";
    door.add(board, fluted);
    door.position.set(0, 0.003, D / 2 - DOOR_T);
    g.add(door);
    return { group: g, door, shelf };
  }

  private *allMeshes(): Generator<THREE.Mesh> {
    const stack: THREE.Object3D[] = [this.group];
    while (stack.length) {
      const o = stack.pop() as THREE.Object3D;
      if ((o as THREE.Mesh).isMesh) yield o as THREE.Mesh;
      stack.push(...o.children);
    }
  }

  get base(): BaseId {
    return this.baseType;
  }

  get baseHeight() {
    return this.baseType === "patas" ? this.dims.legHeight : this.dims.plinthHeight;
  }

  /** Ancho total actual en metros (sin vuelo de la tapa). */
  get width() {
    return this.moduleValue * this.dims.moduleWidth;
  }

  get height() {
    return this.baseHeight + this.dims.bodyHeight + TOP_T;
  }

  setModules(v: number) {
    this.moduleValue = THREE.MathUtils.clamp(v, 2, MAX_MODULES);
    this.layout();
  }

  setExplode(t: number) {
    this.explodeValue = THREE.MathUtils.clamp(t, 0, 1);
    this.layout();
  }

  setBase(b: BaseId) {
    this.baseType = b;
    this.layout();
  }

  private layout() {
    const { moduleWidth: W, depth: D, bodyHeight: H } = this.dims;
    const v = this.moduleValue;
    const e = this.explodeValue;
    const total = v * W;
    const bh = this.baseHeight;
    const center = (Math.ceil(v) - 1) / 2;

    this.modules.forEach((m, i) => {
      // El módulo que entra se extiende desde el borde del anterior (crece en ancho, no flota)
      const s = THREE.MathUtils.clamp(v - i, 0, 1);
      m.group.visible = s > 0.001;
      m.group.scale.set(Math.max(s, 0.001), 1, 1);
      const spread = 0.05 * e * (i - center);
      m.group.position.set(-total / 2 + i * W + (s * W) / 2 + spread, bh, 0);
      m.door.position.z = D / 2 - DOOR_T + 0.3 * e;
      m.shelf.position.z = -DOOR_T / 2 + 0.005 + 0.12 * e;
    });

    this.top.scale.x = total + 0.012;
    this.top.position.set(0, bh + H + TOP_T / 2 + 0.24 * e, 0);

    const zocalo = this.baseType === "zocalo";
    this.plinth.visible = zocalo;
    this.plinth.scale.set(Math.max(total - 0.08, 0.1), this.dims.plinthHeight, 1);
    this.plinth.position.set(0, this.dims.plinthHeight / 2 - 0.16 * e, -0.02);

    this.legs.visible = !zocalo;
    const lx = total / 2 - 0.06;
    const lz = D / 2 - 0.06;
    const corners = [
      [-lx, -lz],
      [lx, -lz],
      [-lx, lz],
      [lx, lz],
    ];
    this.legMeshes.forEach((leg, i) => {
      const c = corners[i] as number[];
      leg.scale.y = this.dims.legHeight;
      leg.position.set(c[0] as number, this.dims.legHeight / 2 - 0.16 * e, c[1] as number);
    });
  }

  /** Clona la geometría visible (para exportar a GLB/USDZ) con el estado actual, sin despiece. */
  exportSnapshot(): THREE.Group {
    const prevE = this.explodeValue;
    this.setExplode(0);
    this.group.updateMatrixWorld(true);
    const out = new THREE.Group();
    out.name = "Ritmo";
    for (const mesh of this.allMeshes()) {
      let visible = true;
      for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (!o.visible) visible = false;
      if (!visible) continue;
      const clone = new THREE.Mesh(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), mesh.material);
      clone.name = mesh.name;
      out.add(clone);
    }
    this.setExplode(prevE);
    return out;
  }
}
