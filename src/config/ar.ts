import type * as THREE from "three";

/** Exporta el mueble configurado a GLB en el navegador (sin servidor). */
export async function exportGlb(object: THREE.Object3D): Promise<Blob> {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(object, { binary: true, onlyVisible: true, maxTextureSize: 1024 });
  return new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
}

export async function exportUsdz(object: THREE.Object3D): Promise<Blob> {
  const { USDZExporter } = await import("three/examples/jsm/exporters/USDZExporter.js");
  const data = await new USDZExporter().parseAsync(object as THREE.Object3D, { maxTextureSize: 1024 });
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

/**
 * Abre la realidad aumentada con model-viewer (WebXR en Android, Quick Look en iOS).
 * Devuelve false si el dispositivo no la admite.
 */
export async function openAR(object: THREE.Object3D, label: string): Promise<boolean> {
  const [glb, usdz] = await Promise.all([exportGlb(object), exportUsdz(object)]);
  await import("@google/model-viewer");
  document.querySelector("model-viewer#ra")?.remove();
  const mv = document.createElement("model-viewer") as ModelViewerEl;
  mv.id = "ra";
  mv.setAttribute("src", URL.createObjectURL(glb));
  mv.setAttribute("ios-src", URL.createObjectURL(usdz));
  mv.setAttribute("ar", "");
  mv.setAttribute("ar-modes", "webxr quick-look");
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
