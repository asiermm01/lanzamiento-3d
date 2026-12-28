/**
 * Busca la altura del suelo a partir de lo que ve ARCore. Sin dependencias, para poder probarlo.
 *
 * ARCore tarda en confirmar un plano, pero reconoce puntos sueltos mucho antes. Se usan los dos:
 *  - Planos: fiables, bastan unas pocas lecturas seguidas.
 *  - Puntos: ruidosos, solo valen si muchos coinciden en la misma altura (nivel provisional).
 * Una vez conocida la altura, el suelo se trata como infinito: el anillo ya no depende de que
 * ARCore vea un plano justo en el centro de la pantalla.
 */
export type Vec3 = { x: number; y: number; z: number };

const MIN_BELOW = 0.45; // el suelo está al menos a esta distancia por debajo del móvil
const MAX_BELOW = 2.4;
const SAME = 0.07; // dos lecturas a menos de esto son la misma superficie
const PLANE_READS = 3;
const PLANE_READS_UP = 60; // subir de nivel exige insistencia: casi siempre es una mesa
const POINT_WINDOW = 60;
const POINT_READS = 14;

export class FloorFinder {
  level: number | null = null;
  /** true si el nivel viene de un plano y no de puntos sueltos. */
  firm = false;
  private candidate = 0;
  private reads = 0;
  private points: number[] = [];

  private plausible(y: number, camY: number) {
    const below = camY - y;
    return below >= MIN_BELOW && below <= MAX_BELOW;
  }

  /** Lectura sobre un plano. `up` es la componente vertical de su normal (1 = horizontal). */
  addPlane(y: number, up: number, camY: number) {
    if (up < 0.9 || !this.plausible(y, camY)) return;
    if (this.firm && this.level !== null && Math.abs(y - this.level) < SAME) {
      this.level += (y - this.level) * 0.1;
      this.reads = 0;
      return;
    }
    if (this.reads > 0 && Math.abs(y - this.candidate) < SAME) this.reads++;
    else {
      this.candidate = y;
      this.reads = 1;
    }
    const higher = this.firm && this.level !== null && y > this.level;
    if (this.reads >= (higher ? PLANE_READS_UP : PLANE_READS)) {
      this.level = this.candidate;
      this.firm = true;
      this.reads = 0;
    }
  }

  /** Lectura sobre un punto suelto. Se ignora en cuanto hay un plano. */
  addPoint(y: number, camY: number) {
    if (this.firm || !this.plausible(y, camY)) return;
    this.points.push(y);
    if (this.points.length > POINT_WINDOW) this.points.shift();
    // El suelo es la superficie más baja con suficientes puntos de acuerdo
    const s = [...this.points].sort((a, b) => a - b);
    for (let i = 0; i + POINT_READS <= s.length; i++) {
      const lo = s[i] as number;
      if ((s[i + POINT_READS - 1] as number) - lo > SAME) continue;
      const group = s.filter((v) => v >= lo && v <= lo + SAME);
      const mid = group[group.length >> 1] as number;
      this.level =
        this.level === null || Math.abs(mid - this.level) > SAME ? mid : this.level + (mid - this.level) * 0.1;
      return;
    }
  }
}

/** Punto del suelo al que apunta el móvil, o null si apunta demasiado alto o demasiado lejos. */
export function aimAtFloor(origin: Vec3, dir: Vec3, level: number, maxDistance = 6): Vec3 | null {
  if (dir.y > -0.08) return null;
  const t = (level - origin.y) / dir.y;
  if (t <= 0) return null;
  const x = dir.x * t;
  const z = dir.z * t;
  if (Math.hypot(x, z) > maxDistance) return null;
  return { x: origin.x + x, y: level, z: origin.z + z };
}
