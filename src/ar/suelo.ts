/**
 * Decide a qué altura está el suelo. Sin dependencias, para poder simularlo y probarlo.
 *
 * Es lo más delicado de la RA: el mueble siempre se dibuja a tamaño real, así que si la altura sale
 * mal se coloca demasiado cerca o demasiado lejos, y se ve flotando y desproporcionado.
 * Por eso no basta con ver una superficie: tiene que mantenerse un tiempo, ocupar cierto espacio y
 * haberse mirado desde varios sitios (sin moverse, el móvil no puede medir distancias).
 *
 * Fuentes, de más a menos fiable:
 *  - "plano": superficies que ARCore ya ha confirmado.
 *  - "profundidad": mapa de profundidad, en los móviles que lo tienen. Sirve en suelos lisos.
 *  - "puntos": puntos sueltos. Último recurso, con condiciones muy estrictas.
 */
export type Vec3 = { x: number; y: number; z: number };
export type Source = "plano" | "profundidad" | "puntos";

type Sample = Vec3 & { t: number; source: Source };
type Group = { level: number; lasted: number; count: number; spread: number; last: number; source: Source };

const WINDOW = 4000; // ms de memoria
const EVERY = 100; // ms entre evaluaciones
const SAME = 0.05; // dos alturas a menos de esto son la misma superficie
const MIN_BELOW = 0.45;
const MAX_BELOW = 1.95;
/**
 * Una superficie cercana al móvil puede ser una mesa o un sofá: cuanto más arriba está, más se espera
 * a ver si aparece algo por debajo. A 1,2 m o más no se espera; a 0,8 m o menos, 3,5 s.
 */
const patience = (below: number) => 3500 * Math.min(1, Math.max(0, (1.2 - below) / 0.4));

const RULES: Record<Source, { lasted: number; count: number; spread: number; moved: number }> = {
  plano: { lasted: 500, count: 10, spread: 0.15, moved: 0.12 },
  profundidad: { lasted: 900, count: 60, spread: 0.4, moved: 0.2 },
  puntos: { lasted: 2500, count: 90, spread: 0.7, moved: 0.25 },
};
/** Los puntos sueltos son ruidosos: se agrupan en una franja más ancha y se toma su mediana. */
const BAND: Record<Source, number> = { plano: SAME, profundidad: SAME, puntos: 0.16 };
const RANK: Record<Source, number> = { plano: 0, profundidad: 1, puntos: 2 };

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] as number;

export class FloorFinder {
  level: number | null = null;
  source: Source | null = null;
  /** Cuánto se ha desplazado el móvil desde que empezó la búsqueda, en metros. */
  moved = 0;
  private samples: Sample[] = [];
  private origin: Vec3 | null = null;
  private evaluated = Number.NEGATIVE_INFINITY;
  private seen = 0;

  reset() {
    this.level = null;
    this.source = null;
    this.moved = 0;
    this.samples = [];
    this.origin = null;
    this.seen = 0;
  }

  /** Anota una superficie vista. `up` es la componente vertical de su normal (1 = horizontal). */
  observe(source: Source, p: Vec3, t: number, up = 1) {
    if (source === "plano" && up < 0.97) return;
    this.samples.push({ x: p.x, y: p.y, z: p.z, t, source });
  }

  /** Se llama en cada fotograma, después de anotar lo visto, con la posición del móvil. */
  update(cam: Vec3, t: number) {
    // Copia explícita: las coordenadas de WebXR son getters y `{ ...cam }` saldría vacío
    this.origin ??= { x: cam.x, y: cam.y, z: cam.z };
    this.moved = Math.max(this.moved, Math.hypot(cam.x - this.origin.x, cam.y - this.origin.y, cam.z - this.origin.z));
    if (t - this.evaluated < EVERY) return;
    this.evaluated = t;
    this.samples = this.samples.filter((s) => t - s.t < WINDOW);

    const valid = (["plano", "profundidad", "puntos"] as const)
      .flatMap((source) => this.groups(source))
      .filter((g) => this.trusted(g, cam));
    const measured = valid.filter((g) => g.source !== "puntos");
    const pool = measured.length ? measured : valid;
    // Entre superficies fiables, el suelo es la más baja; a igual altura, manda la mejor fuente
    pool.sort((a, b) => (Math.abs(a.level - b.level) < SAME ? RANK[a.source] - RANK[b.source] : a.level - b.level));
    const best = pool[0];
    if (!best) return;

    if (this.level === null || this.source === null) return this.accept(best, t);
    const gap = best.level - this.level;
    if (Math.abs(gap) < SAME) {
      this.seen = t;
      if (RANK[best.source] <= RANK[this.source]) {
        this.source = best.source;
        this.level += gap * 0.25;
      }
      return;
    }
    // Más abajo, o de mejor fuente que un nivel por puntos: se cambia. Más arriba, solo si el suelo ya no se ve
    if ((gap < 0 && best.lasted > 800) || (this.source === "puntos" && best.source !== "puntos")) this.accept(best, t);
    else if (gap > 0 && t - this.seen > 3000 && best.lasted > 2500) this.accept(best, t);
  }

  private accept(g: Group, t: number) {
    this.level = g.level;
    this.source = g.source;
    this.seen = t;
  }

  private trusted(g: Group, cam: Vec3) {
    const below = cam.y - g.level;
    if (below < MIN_BELOW || below > MAX_BELOW) return false;
    const r = RULES[g.source];
    if (g.lasted < Math.max(r.lasted, patience(below)) || g.count < r.count || g.spread < r.spread) return false;
    // Los puntos sueltos no miden bien, pero avisan: si muchos caen por debajo, esto es un mueble y no el suelo
    if (g.source !== "puntos" && g.lasted < 3200 && this.pointsBelow(g.level) > 0.3) return false;
    // Un plano que ARCore mantiene un buen rato ya está bien medido aunque aquí conste poco movimiento
    if (this.moved < r.moved && !(g.source === "plano" && g.lasted > 2500)) return false;
    return g.source !== "puntos" || below > 1;
  }

  /** Qué parte de los puntos sueltos está claramente por debajo de una altura. */
  private pointsBelow(level: number) {
    const points = this.samples.filter((s) => s.source === "puntos");
    return points.length < 30 ? 0 : points.filter((s) => s.y < level - 0.2).length / points.length;
  }

  /** Agrupa por altura las lecturas de una fuente. */
  private groups(source: Source): Group[] {
    const all = this.samples.filter((s) => s.source === source).sort((a, b) => a.y - b.y);
    const out: Group[] = [];
    const band = BAND[source];
    let i = 0;
    while (i < all.length) {
      // Franja de altura con más lecturas a partir de aquí
      let best = i;
      let bestN = 0;
      let j = i;
      for (let k = i; k < all.length; k++) {
        while (j < all.length && (all[j] as Sample).y - (all[k] as Sample).y <= band) j++;
        if (j - k > bestN) {
          best = k;
          bestN = j - k;
        }
        // Se cierra el tramo cuando la siguiente lectura ya pertenece a otra superficie
        if (j < all.length && (all[j] as Sample).y - (all[best] as Sample).y > band * 2) break;
      }
      const g = all.slice(best, best + bestN);
      const ts = g.map((s) => s.t);
      const xs = g.map((s) => s.x);
      const zs = g.map((s) => s.z);
      // Con puntos sueltos, además, buena parte tiene que estar de acuerdo
      if (source !== "puntos" || g.length > all.length * 0.35)
        out.push({
          level: median(g.map((s) => s.y)),
          lasted: Math.max(...ts) - Math.min(...ts),
          count: g.length,
          spread: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)),
          last: Math.max(...ts),
          source,
        });
      i = best + bestN;
    }
    return out;
  }
}

/** Punto del suelo al que apunta el móvil, o null si apunta demasiado alto o demasiado lejos para medir bien. */
export function aimAtFloor(origin: Vec3, dir: Vec3, level: number, maxDistance = 4): Vec3 | null {
  if (dir.y > -0.08) return null;
  const t = (level - origin.y) / dir.y;
  if (t <= 0) return null;
  const x = dir.x * t;
  const z = dir.z * t;
  if (Math.hypot(x, z) > maxDistance) return null;
  return { x: origin.x + x, y: level, z: origin.z + z };
}

/**
 * Puntos del mundo a partir del mapa de profundidad: una rejilla en la mitad inferior de la imagen.
 * `depthAt` recibe coordenadas 0–1 desde arriba a la izquierda y devuelve metros hasta el plano de la cámara.
 * `projection` y `world` son las matrices de la vista (por columnas).
 */
export function pointsFromDepth(
  depthAt: (x: number, y: number) => number,
  projection: ArrayLike<number>,
  world: ArrayLike<number>,
): Vec3[] {
  const P = projection as number[];
  const W = world as number[];
  const out: Vec3[] = [];
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 5; j++) {
      const u = 0.12 + (i / 5) * 0.76;
      const v = 0.45 + (j / 4) * 0.5;
      const d = depthAt(u, v);
      // Fuera de este margen la profundidad por movimiento no es fiable
      if (!(d > 0.4 && d < 4)) continue;
      const vx = ((2 * u - 1 + (P[8] as number)) / (P[0] as number)) * d;
      const vy = ((1 - 2 * v + (P[9] as number)) / (P[5] as number)) * d;
      const row = (r: number) =>
        (W[r] as number) * vx + (W[r + 4] as number) * vy - (W[r + 8] as number) * d + (W[r + 12] as number);
      out.push({ x: row(0), y: row(1), z: row(2) });
    }
  return out;
}
