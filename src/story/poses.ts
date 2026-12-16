import type { FinishId } from "../theme/brand";

/** Estado completo de la escena que la narrativa interpola. */
export interface SceneState {
  px: number;
  py: number;
  pz: number;
  tx: number;
  ty: number;
  tz: number;
  /** Desplazamiento lateral del encuadre en pantallas anchas (deja sitio al texto). */
  shift: number;
  fov: number;
  light: number;
  modules: number;
  explode: number;
  /** 0 = roble, 1 = nogal, 2 = salvia (continuo). */
  finish: number;
  /** Solo en pantallas verticales: desplazamiento vertical del encuadre y factor de distancia. */
  mlift: number;
  mfar: number;
}

export const FINISH_ORDER: FinishId[] = ["roble", "nogal", "salvia"];

const base: SceneState = {
  px: 0.9,
  py: 0.78,
  pz: 4.3,
  tx: 0,
  ty: 0.42,
  tz: 0,
  shift: -0.55,
  fov: 32,
  light: 1,
  modules: 3,
  explode: 0,
  finish: 0,
  mlift: -0.42,
  mfar: 1.2,
};

/** Pose al ENTRAR en cada sección (id de la sección → estado). */
export const POSES: Record<string, SceneState> = {
  revelacion: { ...base },
  ritmo: { ...base, px: 1.35, py: 0.78, pz: 1.55, tx: 0.2, ty: 0.4, tz: 0.15, shift: -0.25, fov: 30 },
  materia: { ...base, px: -1.9, py: 1.05, pz: 2.7, tx: 0, ty: 0.38, shift: -0.45 },
  modular: { ...base, px: 0.4, py: 1.0, pz: 5.0, ty: 0.38, shift: -0.6, modules: 2, finish: 2 },
  oficio: { ...base, px: -2.3, py: 1.65, pz: 3.1, ty: 0.5, shift: -0.8, modules: 3, explode: 1, finish: 2 },
  // En móvil el mueble sube a la mitad superior: abajo está la hoja del configurador
  configura: {
    ...base,
    px: 0.6,
    py: 0.95,
    pz: 4.7,
    ty: 0.4,
    shift: -0.5,
    modules: 3,
    explode: 0,
    finish: 0,
    mlift: -0.95,
    mfar: 1.35,
  },
  especificaciones: { ...base, px: 1.7, py: 0.85, pz: 4.3, ty: 0.4, shift: -0.5, modules: 3, finish: 0 },
};

/** Animaciones internas de las secciones altas (con la sección fijada en pantalla). */
export const INNER: Record<string, Partial<SceneState>> = {
  materia: { finish: 2, px: -1.4, pz: 2.9 },
  modular: { modules: 4, pz: 5.8 },
  // Mantiene la pose mientras se usa el configurador (la sección es alta en móvil)
  configura: {},
};

export const SECTION_ORDER = Object.keys(POSES);

export function lerpState(a: SceneState, b: SceneState, t: number): SceneState {
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof SceneState)[]) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

/**
 * Encuadre del configurador en pantallas anchas: aleja y desplaza la cámara para que el mueble elegido
 * quepa entero en el hueco libre a la derecha del panel (con 4 módulos, la pose fija lo tapaba).
 * `textRight` es la fracción del ancho de pantalla que ocupa el panel (0–1).
 */
export function fitBesidePanel(s: SceneState, width: number, aspect: number, textRight: number): SceneState {
  const free = Math.max(0.2, (1 - textRight) * 0.9);
  const tan = Math.tan((s.fov * Math.PI) / 360);
  const depth = 0.23; // el frente del mueble está más cerca de la cámara que su centro
  const dist = s.pz - s.tz;
  const needed = (width * 1.08) / (free * 2 * tan * aspect) + depth;
  const far = Math.max(1, needed / dist);
  const center = textRight; // centro del hueco en coordenadas −1…1: (textRight + 1) / 2 · 2 − 1
  return {
    ...s,
    px: s.tx + (s.px - s.tx) * far,
    py: s.ty + (s.py - s.ty) * far,
    pz: s.tz + dist * far,
    shift: -center * (dist * far - depth) * tan * aspect,
  };
}
