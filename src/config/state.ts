import { BASE_IDS, type BaseId, brand, FINISH_IDS, type FinishId } from "../theme/brand";

export interface Config {
  modules: 2 | 3 | 4;
  finish: FinishId;
  base: BaseId;
}

export const DEFAULT_CONFIG: Config = { modules: 3, finish: "roble", base: "zocalo" };

/** Lee la configuración de la URL (?m=3&f=nogal&b=patas). Valores inválidos → por defecto. */
export function parseConfig(search: string): Config {
  const q = new URLSearchParams(search);
  const m = Number(q.get("m"));
  const f = q.get("f") as FinishId | null;
  const b = q.get("b") as BaseId | null;
  return {
    modules: m === 2 || m === 3 || m === 4 ? m : DEFAULT_CONFIG.modules,
    finish: f && FINISH_IDS.includes(f) ? f : DEFAULT_CONFIG.finish,
    base: b && BASE_IDS.includes(b) ? b : DEFAULT_CONFIG.base,
  };
}

export function serializeConfig(c: Config): string {
  return `?m=${c.modules}&f=${c.finish}&b=${c.base}`;
}

/** Precio orientativo en euros, redondeado a la decena. */
export function priceOf(c: Config): number {
  const p = brand.pricing;
  const raw = (p.fixed + p.perModule * c.modules) * p.finishMultiplier[c.finish] + p.base[c.base];
  return Math.round(raw / 10) * 10;
}

export function widthCm(c: Pick<Config, "modules">): number {
  return Math.round(c.modules * brand.dimensions.moduleWidth * 100);
}

export function heightCm(c: Pick<Config, "base">): number {
  const d = brand.dimensions;
  return Math.round((d.bodyHeight + 0.025 + (c.base === "patas" ? d.legHeight : d.plinthHeight)) * 100);
}

export const formatEuros = (n: number) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);

export function describeConfig(c: Config): string {
  return `${brand.product} de ${c.modules} módulos (${widthCm(c)} cm), ${brand.finishes[c.finish].label.toLowerCase()}, ${brand.bases[c.base].label.toLowerCase()}`;
}
