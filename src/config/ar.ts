import type * as THREE from "three";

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

type ModelViewerEl = HTMLElement & { canActivateAR: boolean; activateAR: () => Promise<void> };

/** URL pública del modelo pregenerado (scripts/export-models.mjs) para una configuración. */
export function modelUrl(c: { modules: number; finish: string; base: string }, ext: "glb" | "usdz"): string {
  return new URL(`${import.meta.env.BASE_URL}models/ritmo-${c.modules}-${c.finish}-${c.base}.${ext}`, location.href)
    .href;
}

/**
 * Abre la realidad aumentada con model-viewer usando modelos estáticos con URL pública:
 * Scene Viewer (app nativa de Google, la más estable en Android), Quick Look en iOS y, si no, WebXR.
 * Devuelve false si el dispositivo no la admite.
 */
/**
 * Intent de Android que abre Scene Viewer (la RA nativa de Google) a través de ARCore, que es lo que
 * tiene cualquier móvil con RA (no depende de la app de Google). Si no se puede abrir, Chrome vuelve a la página con #ra-no-disponible.
 */
export function sceneViewerIntent(
  c: { modules: number; finish: string; base: string },
  label: string,
  pageUrl: string = location.href,
): string {
  const params = new URLSearchParams({
    file: modelUrl(c, "glb"),
    mode: "ar_only",
    title: label,
    resizable: "false",
  });
  const fallback = `${pageUrl.split("#")[0]}#ra-no-disponible`;
  return (
    `intent://arvr.google.com/scene-viewer/1.0?${params}#Intent;scheme=https;` +
    "package=com.google.ar.core;action=android.intent.action.VIEW;" +
    `S.browser_fallback_url=${encodeURIComponent(fallback)};end;`
  );
}

const isAndroid = () => /android/i.test(navigator.userAgent);
const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export async function openAR(
  c: { modules: number; finish: string; base: string },
  label: string,
  native = true,
): Promise<boolean> {
  // Android e iOS: se lanza la RA nativa en el mismo instante del toque (sin esperas), porque los
  // navegadores solo abren otra app si la orden llega dentro del gesto del usuario.
  if (native && isAndroid()) {
    location.href = sceneViewerIntent(c, label);
    return true;
  }
  if (isIOS()) {
    const a = document.createElement("a");
    a.rel = "ar";
    a.href = modelUrl(c, "usdz");
    a.append(document.createElement("img"));
    a.click();
    return true;
  }
  // Resto (visores WebXR): model-viewer
  await import("@google/model-viewer");
  document.querySelector("model-viewer#ra")?.remove();
  const mv = document.createElement("model-viewer") as ModelViewerEl;
  mv.id = "ra";
  mv.setAttribute("src", modelUrl(c, "glb"));
  mv.setAttribute("ios-src", modelUrl(c, "usdz"));
  mv.setAttribute("ar", "");
  mv.setAttribute("ar-modes", "scene-viewer quick-look webxr");
  mv.setAttribute("ar-scale", "fixed");
  mv.setAttribute("ar-placement", "floor");
  mv.setAttribute("alt", label);
  mv.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.append(mv);
  await customElements.whenDefined("model-viewer");
  await new Promise((r) => setTimeout(r, 300));
  if (!mv.canActivateAR) return false;
  await mv.activateAR();
  return true;
}
