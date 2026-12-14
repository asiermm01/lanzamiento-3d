/**
 * TEMA INTERCAMBIABLE. Para adaptar la demo a otra marca, edita solo este archivo
 * (y el logotipo en public/brand/). Colores, tipografías, textos, acabados y precios.
 */
export const brand = {
  name: "Lindero",
  product: "Ritmo",
  productType: "Aparador modular",
  colors: {
    paper: "#f3efe8",
    ink: "#1d1a16",
    wood: "#8a5a34",
    sage: "#7d8b74",
    accent: "#a84c26",
    muted: "#5b5248",
  },
  fonts: {
    display: '"Fraunces Variable", Georgia, serif',
    body: '"Inter Variable", system-ui, sans-serif',
  },
  /** Medidas en metros. */
  dimensions: {
    moduleWidth: 0.6,
    depth: 0.45,
    bodyHeight: 0.62,
    plinthHeight: 0.1,
    legHeight: 0.18,
    flutesPerModule: 48,
  },
  finishes: {
    roble: {
      label: "Roble natural",
      description: "Roble europeo aceitado, veta suave y tono miel.",
      base: "#b98a5a",
      grain: "#9c7347",
      roughness: 0.62,
      clearcoat: 0.05,
      grainStrength: 1,
    },
    nogal: {
      label: "Nogal",
      description: "Nogal americano macizo, oscuro y profundo.",
      base: "#5e3d27",
      grain: "#3b2416",
      roughness: 0.5,
      clearcoat: 0.25,
      grainStrength: 1,
    },
    salvia: {
      label: "Lacado salvia",
      description: "Lacado mate al agua sobre roble; la veta se intuye bajo el color.",
      base: "#8d9a83",
      grain: "#7c8972",
      roughness: 0.42,
      clearcoat: 0.35,
      grainStrength: 0.25,
    },
  },
  bases: {
    zocalo: { label: "Zócalo de madera" },
    patas: { label: "Patas de acero negro" },
  },
  /** Precios orientativos de la DEMO (marca ficticia). En euros. */
  pricing: {
    perModule: 400,
    fixed: 490,
    finishMultiplier: { roble: 1, nogal: 1.15, salvia: 1.08 },
    base: { zocalo: 0, patas: 90 },
  },
} as const;

export type FinishId = keyof typeof brand.finishes;
export type BaseId = keyof typeof brand.bases;
export const FINISH_IDS = Object.keys(brand.finishes) as FinishId[];
export const BASE_IDS = Object.keys(brand.bases) as BaseId[];

/** Escribe los colores y fuentes del tema como variables CSS. */
export function applyThemeToDocument(doc: Document = document) {
  const s = doc.documentElement.style;
  for (const [k, v] of Object.entries(brand.colors)) s.setProperty(`--${k}`, v);
  s.setProperty("--font-display", brand.fonts.display);
  s.setProperty("--font-body", brand.fonts.body);
}
