import * as THREE from "three";
import type { LightEstimate } from "../ar/escena";
import { aimAtFloor, FloorFinder, pointsFromDepth, type Vec3 } from "../ar/suelo";
import type { FinishId } from "../theme/brand";

/**
 * Realidad aumentada propia con WebXR (Chrome en Android con ARCore).
 *
 * Por qué propia y no model-viewer: allí la colocación la decide el componente y en móviles
 * modestos el mueble «se iba». Aquí:
 *  - Un anillo marca el suelo; el mueble solo aparece al tocar. Varios rayos buscan a la vez planos
 *    y profundidad, y el anillo no sale hasta que la altura es fiable (src/ar/suelo.ts).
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
  buscando: "Apunta al suelo y da un paso a cada lado",
  dificil: "Sigue moviéndote. Ayuda que haya luz y algo de dibujo: una alfombra, una junta",
  alto: "Apunta más abajo, a menos de 4 metros",
  perdido: "El móvil ha perdido la referencia. Muévelo despacio, apuntando al suelo",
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

/** Con ?ra-datos en la dirección, enseña lo que mide el móvil: sirve para afinar en dispositivos reales. */
function debugPanel(overlay: HTMLElement) {
  const box = document.createElement("pre");
  box.className = "ra-datos";
  overlay.append(box);
  let frames = 0;
  let since = performance.now();
  return (floor: FloorFinder, pose: XRViewerPose | null, depth: boolean, target: THREE.Vector3) => {
    frames++;
    const now = performance.now();
    if (now - since < 500) return;
    const y = pose?.transform.position.y;
    const n = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2).replace(".", ","));
    box.textContent = [
      `fuente: ${floor.source ?? "ninguna"}`,
      `móvil sobre el suelo: ${n(y !== undefined && floor.level !== null ? y - floor.level : null)} m`,
      `mueble − suelo: ${n(floor.level === null ? null : target.y - floor.level)} m`,
      `movido: ${n(floor.moved)} m`,
      `profundidad: ${depth ? "sí" : "no"} · posición: ${pose ? "sí" : "perdida"}`,
      `${Math.round((frames * 1000) / (now - since))} fps`,
    ].join("\n");
    frames = 0;
    since = now;
  };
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

/** Rayos de búsqueda, en el espacio del móvil: el centro y una rejilla hacia abajo, donde suele estar el suelo. */
const RAYS = [
  [0, 0],
  [0, -0.3],
  [0, -0.6],
  [-0.25, -0.15],
  [0.25, -0.15],
  [-0.25, -0.5],
  [0.25, -0.5],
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
    optionalFeatures: ["anchors", "dom-overlay", "light-estimation", "depth-sensing"],
    domOverlay: { root: overlay },
    depthSensing: { usagePreference: ["cpu-optimized"], dataFormatPreference: ["luminance-alpha", "float32"] },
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
    const { scene, holder, turn } = ar;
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

    const debug = location.search.includes("ra-datos") ? debugPanel(overlay) : null;
    await renderer.xr.setSession(session);
    // ARCore puede rehacer su mapa (p. ej. al volver de otra app): lo medido antes ya no vale
    renderer.xr.getReferenceSpace()?.addEventListener("reset", () => floor.reset());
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
    let trackedAt = performance.now();
    let depthOk = session.enabledFeatures?.includes("depth-sensing") ?? false;
    let depthAt = 0;
    cleanup.unshift(() => {
      for (const source of [...planes, ...points]) source.cancel();
    });
    /** Punto del suelo al que apunta el móvil ahora, y desde dónde y hacia dónde se mira. */
    let aim: { point: Vec3; origin: Vec3; dir: Vec3 } | null = null;
    /** Mirada con la que se colocó: si la altura del suelo se corrige, el mueble sigue en el punto señalado. */
    let gaze: { origin: Vec3; dir: Vec3 } | null = null;
    const target = new THREE.Vector3();
    const facing = new THREE.Quaternion();
    const ONE = new THREE.Vector3(1, 1, 1);
    const position = new THREE.Vector3();
    setHint("buscando");

    /** Fija el mueble en `target`. Con anclas, ARCore lo mantiene pegado al suelo aunque corrija su mapa. */
    const pin = (frame: XRFrame, ref: XRReferenceSpace) => {
      const current = ++placement;
      anchor?.delete();
      anchor = null;
      const transform = new XRRigidTransform(
        { x: target.x, y: target.y, z: target.z },
        { x: facing.x, y: facing.y, z: facing.z, w: facing.w },
      );
      frame
        .createAnchor?.(transform, ref)
        ?.then((a) => {
          if (placed && current === placement) anchor = a;
          else a.delete();
        })
        .catch(() => {});
    };

    const place = (frame: XRFrame) => {
      const ref = renderer.xr.getReferenceSpace();
      if (!ref || !aim) return;
      const { point, origin, dir } = aim;
      gaze = { origin, dir };
      target.set(point.x, point.y, point.z);
      position.copy(target);
      // El frente mira a quien lo coloca
      facing.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(origin.x - point.x, origin.z - point.z));
      holder.matrix.compose(position, facing, ONE);
      holder.matrixWorldNeedsUpdate = true;
      holder.visible = true;
      reticle.visible = false;
      placed = true;
      placedAt = performance.now();
      ar.refreshShadow();
      btnReplace.hidden = false;
      setHint("colocado");
      pin(frame, ref);
    };

    session.addEventListener("select", (ev) => {
      if (!placed && aim) place(ev.frame);
    });

    btnReplace.addEventListener("click", () => {
      placed = false;
      placement++;
      anchor?.delete();
      anchor = null;
      gaze = null;
      holder.visible = false;
      btnReplace.hidden = true;
      searchingSince = performance.now();
      floor.reset(); // si la medida era mala, se vuelve a medir desde cero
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
      const now = performance.now();
      const pose = frame.getViewerPose(ref);
      // Con la posición perdida ARCore sigue dando una estimada: medir con ella colocaría el mueble mal
      const tracked = pose && !pose.emulatedPosition ? pose : null;
      if (tracked) {
        trackedAt = now;
        const { position: cam, matrix: m } = tracked.transform;
        const see = (sources: XRHitTestSource[], kind: "plano" | "puntos") => {
          for (const source of sources)
            for (const hit of frame.getHitTestResults(source)) {
              const t = hit.getPose(ref)?.transform;
              // matrix[5]: cuánto apunta hacia arriba la normal de la superficie
              if (t) floor.observe(kind, t.position, now, t.matrix[5]);
            }
        };
        see(planes, "plano");
        if (floor.source === null || floor.source === "puntos") see(points, "puntos");
        if (depthOk && now - depthAt > 120) {
          depthAt = now;
          try {
            const v = tracked.views[0] as XRView;
            const depth = frame.getDepthInformation?.(v);
            if (depth) {
              const seen = pointsFromDepth(
                (x, y) => depth.getDepthInMeters(x, y),
                v.projectionMatrix,
                v.transform.matrix,
              );
              for (const p of seen) floor.observe("profundidad", p, now);
            }
          } catch {
            depthOk = false; // el navegador la anuncia pero no la da: se sigue sin ella
          }
        }
        floor.update(cam, now);
        const dir = { x: -(m[8] as number), y: -(m[9] as number), z: -(m[10] as number) };
        const point = floor.level === null ? null : aimAtFloor(cam, dir, floor.level);
        aim = point && { point, origin: { x: cam.x, y: cam.y, z: cam.z }, dir };
      } else aim = null;

      if (!placed) {
        if (aim) {
          const p = new THREE.Vector3(aim.point.x, aim.point.y, aim.point.z);
          // Suaviza el temblor de la mano solo en el dibujo: el mueble se coloca donde se apunta
          const shown = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
          reticle.matrix.makeTranslation(reticle.visible && shown.distanceTo(p) < 0.6 ? shown.lerp(p, 0.4) : p);
          reticle.visible = true;
          setHint("listo");
        } else {
          reticle.visible = false;
          if (now - trackedAt > 1200) setHint("perdido");
          else if (floor.level !== null) setHint("alto");
          else setHint(now - searchingSince > 9000 ? "dificil" : "buscando");
        }
      }
      const light = probe && (frame as LightFrame).getLightEstimate?.(probe);
      if (light) ar.applyLight(light);
      if (placed) {
        if (anchor && frame.trackedAnchors?.has(anchor)) {
          const ap = frame.getPose(anchor.anchorSpace, ref)?.transform;
          if (ap) {
            target.set(ap.position.x, ap.position.y, ap.position.z);
            facing.set(ap.orientation.x, ap.orientation.y, ap.orientation.z, ap.orientation.w);
          }
        }
        // Si el suelo resulta estar a otra altura, se recalcula el punto señalado: bajar el mueble sin
        // alejarlo lo dejaría a una distancia equivocada y se vería grande
        if (tracked && floor.level !== null && gaze && Math.abs(floor.level - target.y) > 0.03) {
          // Pasado un rato, el mapa de ARCore puede haberse movido y la mirada guardada ya no sirve: solo altura
          const fixed =
            now - placedAt < 20_000
              ? aimAtFloor(gaze.origin, gaze.dir, floor.level, 8)
              : { x: target.x, y: floor.level, z: target.z };
          if (fixed) {
            target.set(fixed.x, fixed.y, fixed.z);
            pin(frame, ref);
          }
        }
        position.lerp(target, position.distanceTo(target) < 0.002 ? 1 : 0.12);
        holder.matrix.compose(position, facing, ONE);
        holder.matrixWorldNeedsUpdate = true;
        // Las medidas se leen al colocar y luego se retiran
        const age = now - placedAt;
        tag.material.opacity = THREE.MathUtils.clamp((5000 - age) / 600, 0, 1);
        tag.visible = age < 5000;
      }
      debug?.(floor, tracked, depthOk, target);
      renderer.render(scene, camera);
    });
  }
}
