import { INNER, lerpState, POSES, type SceneState } from "./poses";

export interface Keyframe {
  y: number;
  state: SceneState;
  section: string;
}

export interface SectionBox {
  id: string;
  top: number;
  height: number;
}

/**
 * Convierte las secciones del documento en fotogramas clave sobre el scroll (px).
 * Llegada: la parte superior de la sección está al 25 % de la pantalla.
 * Secciones con animación interna: al final de la sección se aplica INNER.
 */
export function buildKeyframes(sections: SectionBox[], vh: number): Keyframe[] {
  const out: Keyframe[] = [];
  for (const s of sections) {
    const pose = POSES[s.id];
    if (!pose) continue;
    const arrive = out.length === 0 ? 0 : Math.max(0, s.top - vh * 0.25);
    out.push({ y: arrive, state: pose, section: s.id });
    const inner = INNER[s.id];
    if (inner)
      out.push({ y: Math.max(arrive + 1, s.top + s.height - vh), state: { ...pose, ...inner }, section: s.id });
  }
  return out;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Estado interpolado para una posición de scroll. */
export function stateAt(frames: Keyframe[], y: number): { state: SceneState; section: string } {
  const first = frames[0];
  if (!first) throw new Error("Sin fotogramas");
  if (y <= first.y) return { state: first.state, section: first.section };
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i] as Keyframe;
    const b = frames[i + 1] as Keyframe;
    if (y >= a.y && y < b.y) {
      const t = smooth((y - a.y) / (b.y - a.y));
      return { state: lerpState(a.state, b.state, t), section: t < 0.5 ? a.section : b.section };
    }
  }
  const last = frames[frames.length - 1] as Keyframe;
  return { state: last.state, section: last.section };
}

/** Movimiento reducido: sin interpolar, la pose del último fotograma alcanzado. */
export function snappedStateAt(frames: Keyframe[], y: number): { state: SceneState; section: string } {
  let current = frames[0] as Keyframe;
  for (const f of frames) if (y + 1 >= f.y) current = f;
  return { state: current.state, section: current.section };
}
