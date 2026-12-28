import * as THREE from "three";
import type { LightEstimate } from "../ar/escena";
import { aimAtFloor, FloorFinder } from "../ar/suelo";
import type { FinishId } from "../theme/brand";

/**
 * Realidad aumentada propia con WebXR (Chrome en Android con ARCore).
 *
 * Por qué propia y no model-viewer: allí la colocación la decide el componente y en móviles
 * modestos el mueble «se iba». Aquí:
 *  - Un anillo marca el suelo; el mueble solo aparece al tocar. Varios rayos buscan a la vez planos
 *    y puntos, y una vez conocida la altura el anillo se mantiene (src/ar/suelo.ts).
 *  - Una vez colocado no se recalcula: queda atado a un ancla de ARCore (que el sistema va
 *    corrigiendo a medida que entiende mejor la habitación) o, sin anclas, a un punto fijo.
 *  - Deslizar gira el mueble; «Recolocar» vuelve a mostrar el anillo.
 *  - Tamaño real 1:1, con la luz de la habitación y sombras (src/ar/escena.ts).
 */

export type XRHooks = {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
};

/** Estimación de luz (WebXR Lighting Estimation), que aún no está en @types/webxr. */
type LightSession = XRSession & { requestLightProbe?: () => Promise<object> };
type LightFrame = XRFrame & { getLightEstimate?: (probe: object) => LightEstimate | null };

/** La escena de RA pesa y solo hace falta en móviles compatibles: se descarga aparte, en cuanto se sabe que lo es. */
const loadScene = () => import("../ar/escena");

let support: boolean | null = null;

/** Comprueba en segundo plano si hay WebXR con RA (la petición de sesión debe ir luego sin esperas). */
export function primeWebXRSupport(): void {
  const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
  if (!xr) {
    support = false;
    return;
  }
  xr.isSessionSupported("immersive-ar")
    .then((ok) => {
      support = ok;
      if (ok) loadScene().catch(() => {}); // si falla, se reintenta al abrir la RA
    })
    .catch(() => {
      support = false;
    });
}

export const webxrSupported = () => support === true;

const HINTS = {
  buscando: "Apunta al suelo y mueve el móvil despacio de lado a lado",
  dificil: "Busca un suelo con más luz o con dibujo: una alfombra, una junta, una sombra",
  alto: "Baja un poco el móvil, hacia el suelo",
  listo: "Toca la pantalla para colocar el mueble",
  colocado: "Desliza para girarlo · Recolocar para moverlo",
};

function buildOverlay(label: string) {
  const root = document.createElement("div");
  root.className = "ra-overlay";
  root.innerHTML = `
    <p class="ra-hint" role="status" aria-live="polite"></p>
    <div class="ra-bar">
      <button type="button" class="btn secondary" data-ra="recolocar" hidden>Recolocar</button>
      <button type="button" class="btn" data-ra="salir">Salir</button>
    </div>`;
  root.setAttribute("aria-label", `Realidad aumentada: ${label}`);
  // Los toques en los botones no deben contar como «colocar»
  for (const b of root.querySelectorAll("button")) b.addEventListener("beforexrselect", (e) => e.preventDefault());
  return root;
}

/** Etiqueta flotante con las medidas reales, siempre de cara a la cámara. */
function measureLabel(text: string) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 160;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "rgba(29,26,22,0.78)";
  ctx.beginPath();
  ctx.roundRect(8, 8, 1008, 144, 72);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "600 58px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 512, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(0.64, 0.1, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/** Rayos de búsqueda, en el espacio del móvil: el centro y algo por debajo y a los lados. */
const RAYS = [
  [0, 0],
  [0, -0.35],
  [-0.28, -0.2],
  [0.28, -0.2],
] as const;

async function requestSources(session: XRSession, space: XRSpace, type: XRHitTestTrackableType) {
  const found = await Promise.all(
    RAYS.map(async ([x, y]) => {
      try {
        const offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x, y, z: -1, w: 0 });
        return await session.requestHitTestSource?.({ space, entityTypes: [type], offsetRay });
      } catch {
        return undefined; // tipo no admitido por el navegador: se sigue con el resto
      }
    }),
  );
  return found.filter((s): s is XRHitTestSource => !!s);
}

/**
 * Abre la sesión de RA. Debe llamarse dentro del gesto del usuario (sin await antes),
 * porque el navegador solo concede la cámara a una acción directa.
 */
export function startWebXR(
  model: THREE.Object3D,
  finish: FinishId,
  label: string,
  measure: string,
  hooks: XRHooks = {},
): Promise<void> {
  const xr = (navigator as Navigator & { xr: XRSystem }).xr;
  const overlay = buildOverlay(label);
  document.body.append(overlay);
  const hint = overlay.querySelector(".ra-hint") as HTMLElement;
  const btnReplace = overlay.querySelector('[data-ra="recolocar"]') as HTMLButtonElement;
  const btnExit = overlay.querySelector('[data-ra="salir"]') as HTMLButtonElement;
  const setHint = (k: keyof typeof HINTS) => {
    if (hint.dataset.k !== k) {
      hint.dataset.k = k;
      hint.textContent = HINTS[k];
    }
  };

  const request = xr.requestSession("immersive-ar", {
    requiredFeatures: ["hit-test"],
    optionalFeatures: ["anchors", "dom-overlay", "light-estimation"],
    domOverlay: { root: overlay },
  } as XRSessionInit);

  return request.then(
    async (session) => {
      overlay.classList.add("activa");
      hooks.onStart?.();
      // Se escucha el final desde el principio: se puede salir mientras aún se prepara la escena
      const ended = new Promise<void>((resolve) => {
        session.addEventListener("end", () => resolve(), { once: true });
      });
      const cleanup: (() => void)[] = [];
      let failed = false;
      try {
        await run(session, cleanup);
      } catch {
        failed = true;
        await session.end().catch(() => {});
      }
      await ended;
      for (const step of cleanup) {
        try {
          step();
        } catch {
          // Un recurso que el navegador ya cerró con la sesión no debe impedir limpiar el resto
        }
      }
      overlay.remove();
      hooks.onEnd?.();
      if (failed) hooks.onError?.("La realidad aumentada se ha interrumpido. Vuelve a intentarlo.");
    },
    (err: unknown) => {
      overlay.remove();
      hooks.onError?.(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Para ver el mueble en tu espacio, permite el acceso a la cámara."
          : "No se pudo iniciar la realidad aumentada en este navegador.",
      );
    },
  );

  async function run(session: XRSession, cleanup: (() => void)[]) {
    const { ArScene } = await loadScene();
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    // Chrome dibuja la RA por debajo de la resolución de la pantalla y las estrías se emborronan
    const native = typeof XRWebGLLayer === "undefined" ? 1 : XRWebGLLayer.getNativeFramebufferScaleFactor(session);
    renderer.xr.setFramebufferScaleFactor(Math.min(Math.max(native, 1), 1.3));
    renderer.domElement.className = "ra-canvas";
    document.body.append(renderer.domElement);
    cleanup.push(() => {
      renderer.setAnimationLoop(null);
      renderer.domElement.remove();
      renderer.dispose();
    });

    const ar = new ArScene(renderer, model, finish);
    const { scene, holder, lift, turn } = ar;
    const camera = new THREE.PerspectiveCamera();
    const tag = measureLabel(measure);
    tag.position.y = ar.height + 0.16;
    turn.add(tag);
    cleanup.unshift(
      () => ar.dispose(),
      () => {
        tag.material.map?.dispose();
        tag.material.dispose();
      },
    );

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.14, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
    );
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);

    await renderer.xr.setSession(session);
    const viewer = await session.requestReferenceSpace("viewer");
    const planes = await requestSources(session, viewer, "plane");
    const points = await requestSources(session, viewer, "point");
    const probe = await (session as LightSession).requestLightProbe?.().catch(() => undefined);
    // Compila los materiales ya: si no, el primer fotograma con el mueble se atasca
    holder.visible = true;
    renderer.compile(scene, camera);
    holder.visible = false;

    const floor = new FloorFinder();
    let searchingSince = performance.now();
    let placed = false;
    let placedAt = 0;
    let placement = 0;
    let anchor: XRAnchor | null = null;
    cleanup.unshift(() => {
      for (const source of [...planes, ...points]) source.cancel();
    });
    // Punto del suelo al que apunta el móvil en el último fotograma
    let lastHit: THREE.Vector3 | null = null;
    setHint("buscando");

    const place = (frame: XRFrame) => {
      const ref = renderer.xr.getReferenceSpace();
      if (!ref || !lastHit) return;
      // Solo la posición del suelo; la orientación se calcula para que el frente mire al usuario
      const p = lastHit.clone();
      const cam = renderer.xr.getCamera().getWorldPosition(new THREE.Vector3());
      const yaw = Math.atan2(cam.x - p.x, cam.z - p.z);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const fixed = new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1));
      holder.matrix.copy(fixed);
      holder.matrixWorldNeedsUpdate = true;
      holder.visible = true;
      lift.position.y = 0;
      reticle.visible = false;
      placed = true;
      const current = ++placement;
      placedAt = performance.now();
      ar.refreshShadow();
      btnReplace.hidden = false;
      setHint("colocado");
      // Con anclas, ARCore mantiene el punto pegado al suelo real aunque corrija su mapa
      const transform = new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w });
      frame
        .createAnchor?.(transform, ref)
        ?.then((a) => {
          if (placed && current === placement) anchor = a;
          else a.delete();
        })
        .catch(() => {});
    };

    session.addEventListener("select", (ev) => {
      if (!placed && lastHit) place(ev.frame);
    });

    btnReplace.addEventListener("click", () => {
      placed = false;
      anchor?.delete();
      anchor = null;
      holder.visible = false;
      btnReplace.hidden = true;
      searchingSince = performance.now();
      setHint("buscando");
    });
    btnExit.addEventListener("click", () => void session.end());

    // Deslizar en horizontal gira el mueble
    let lastX: number | null = null;
    overlay.addEventListener("pointerdown", (e) => {
      lastX = e.clientX;
    });
    overlay.addEventListener("pointermove", (e) => {
      if (lastX === null || !placed) return;
      turn.rotation.y += (e.clientX - lastX) * 0.012;
      lastX = e.clientX;
      ar.refreshShadow();
    });
    const release = () => {
      lastX = null;
    };
    overlay.addEventListener("pointerup", release);
    overlay.addEventListener("pointercancel", release);

    renderer.setAnimationLoop((_t, frame) => {
      if (!frame) return;
      const ref = renderer.xr.getReferenceSpace();
      if (!ref) return;
      const view = frame.getViewerPose(ref)?.transform;
      if (view) {
        const camY = view.position.y;
        for (const source of planes)
          for (const hit of frame.getHitTestResults(source)) {
            const t = hit.getPose(ref)?.transform;
            // matrix[5]: cuánto apunta hacia arriba la normal de la superficie
            if (t) floor.addPlane(t.position.y, t.matrix[5] ?? 0, camY);
          }
        if (!floor.firm)
          for (const source of points)
            for (const hit of frame.getHitTestResults(source)) {
              const t = hit.getPose(ref)?.transform;
              if (t) floor.addPoint(t.position.y, camY);
            }
      }
      if (!placed) {
        const m = view?.matrix;
        const aim =
          view && m && floor.level !== null
            ? aimAtFloor(view.position, { x: -(m[8] ?? 0), y: -(m[9] ?? 0), z: -(m[10] ?? 0) }, floor.level)
            : null;
        if (aim) {
          const p = new THREE.Vector3(aim.x, aim.y, aim.z);
          // Suaviza el temblor de la mano, salvo que el salto sea grande
          lastHit = lastHit && lastHit.distanceTo(p) < 0.6 ? lastHit.lerp(p, 0.35) : p;
          reticle.matrix.makeTranslation(lastHit);
          reticle.visible = true;
          setHint("listo");
        } else {
          lastHit = null;
          reticle.visible = false;
          if (floor.level !== null) setHint("alto");
          else setHint(performance.now() - searchingSince > 7000 ? "dificil" : "buscando");
        }
      }
      const light = probe && (frame as LightFrame).getLightEstimate?.(probe);
      if (light) ar.applyLight(light);
      if (placed && anchor && frame.trackedAnchors?.has(anchor)) {
        const ap = frame.getPose(anchor.anchorSpace, ref);
        if (ap) {
          holder.matrix.fromArray(ap.transform.matrix);
          holder.matrixWorldNeedsUpdate = true;
        }
      }
      if (placed) {
        // Colocado con un nivel provisional: cuando ARCore confirma el plano, se corrige sin saltos
        if (floor.firm && floor.level !== null) {
          const gap = floor.level - (holder.matrix.elements[13] as number);
          if (Math.abs(gap) < 0.25) lift.position.y += (gap - lift.position.y) * 0.05;
        }
        // Las medidas se leen al colocar y luego se retiran
        const age = performance.now() - placedAt;
        tag.material.opacity = THREE.MathUtils.clamp((5000 - age) / 600, 0, 1);
        tag.visible = age < 5000;
      }
      renderer.render(scene, camera);
    });
  }
}
