import type * as THREE from "three";
import type { FinishId } from "../theme/brand";
import { startWebXR, webxrSupported, type XRHooks } from "./webxr";

/** Exporta el mueble configurado a GLB en el navegador (sin servidor). */
export async function exportGlb(object: THREE.Object3D): Promise<Blob> {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(object, { binary: true, onlyVisible: true, maxTextureSize: 512 });
  return new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
}

export async function exportUsdz(object: THREE.Object3D): Promise<Blob> {
  const { USDZExporter } = await import("three/examples/jsm/exporters/USDZExporter.js");
  const data = await new USDZExporter().parseAsync(object as THREE.Object3D, { maxTextureSize: 512 });
  return new Blob([data], { type: "model/vnd.usdz+zip" });
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

/** URL pública del modelo pregenerado (scripts/export-models.mjs) para una configuración. */
export function modelUrl(c: { modules: number; finish: string; base: string }, ext: "glb" | "usdz"): string {
  return new URL(`${import.meta.env.BASE_URL}models/ritmo-${c.modules}-${c.finish}-${c.base}.${ext}`, location.href)
    .href;
}

/**
 * Intent de Android que abre Scene Viewer (el visor de RA de Google, en la app de Google) con el
 * modelo publicado. Solo se usa si el navegador no tiene WebXR. Si no se puede abrir, Chrome
 * vuelve a la página cambiando el # a #ra-no-disponible.
 */
export function sceneViewerIntent(
  c: { modules: number; finish: string; base: string },
  label: string,
  pageUrl: string = location.href,
): string {
  const params = new URLSearchParams({
    file: modelUrl(c, "glb"),
    mode: "ar_preferred",
    title: label,
    resizable: "false",
  });
  const fallback = `${pageUrl.split("#")[0]}#ra-no-disponible`;
  return (
    `intent://arvr.google.com/scene-viewer/1.0?${params}#Intent;scheme=https;` +
    "package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;" +
    `S.browser_fallback_url=${encodeURIComponent(fallback)};end;`
  );
}

const isAndroid = () => /android/i.test(navigator.userAgent);
const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export type ArRoute = "quicklook" | "webxr" | "sceneviewer" | "ninguna";

/** Qué RA usar en este dispositivo: Quick Look en iOS, WebXR propia si existe y, si no, Scene Viewer en Android. */
export function arRoute(native = true): ArRoute {
  if (isIOS()) return "quicklook";
  if (webxrSupported()) return "webxr";
  if (native && isAndroid()) return "sceneviewer";
  return "ninguna";
}

/**
 * Abre la RA. Todo lo que lanza la cámara o otra app ocurre de forma síncrona dentro del toque,
 * porque los navegadores solo lo permiten como respuesta directa a un gesto del usuario.
 * Devuelve la ruta usada ("ninguna" si el dispositivo no admite RA).
 */
export function openAR(
  c: { modules: number; finish: FinishId; base: string },
  label: string,
  measure: string,
  model: () => THREE.Object3D,
  hooks: XRHooks = {},
  native = true,
): ArRoute {
  const route = arRoute(native);
  if (route === "quicklook") {
    const a = document.createElement("a");
    a.rel = "ar";
    a.href = modelUrl(c, "usdz");
    a.append(document.createElement("img"));
    a.click();
  } else if (route === "webxr") {
    void startWebXR(model(), c.finish, label, measure, hooks);
  } else if (route === "sceneviewer") {
    location.href = sceneViewerIntent(c, label);
  }
  return route;
}
