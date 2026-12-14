import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Realidad aumentada propia con WebXR (Chrome en Android con ARCore).
 *
 * Por qué propia y no model-viewer: allí la colocación la decide el componente y en móviles
 * modestos el mueble «se iba». Aquí:
 *  - Un anillo marca el suelo detectado; el mueble solo aparece al tocar.
 *  - Una vez colocado no se recalcula: queda atado a un ancla de ARCore (que el sistema va
 *    corrigiendo a medida que entiende mejor la habitación) o, sin anclas, a un punto fijo.
 *  - Deslizar gira el mueble; «Recolocar» vuelve a mostrar el anillo.
 *  - Tamaño real 1:1 y sombra suave bajo el mueble.
 */

export type XRHooks = {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
};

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
    })
    .catch(() => {
      support = false;
    });
}

export const webxrSupported = () => support === true;

const HINTS = {
  buscando: "Apunta al suelo y mueve el móvil despacio",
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

/** Sombra suave: rectángulo con bordes difuminados, sin mapas de sombras (barato en móvil). */
function blobShadow(width: number, depth: number) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.filter = "blur(18px)";
  ctx.fillStyle = "rgba(0,0,0,1)";
  ctx.fillRect(40, 40, 176, 176);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.42, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.35, depth * 1.6), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.002;
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * Abre la sesión de RA. Debe llamarse dentro del gesto del usuario (sin await antes),
 * porque el navegador solo concede la cámara a una acción directa.
 */
export function startWebXR(model: THREE.Object3D, label: string, measure: string, hooks: XRHooks = {}): Promise<void> {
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
    optionalFeatures: ["anchors", "dom-overlay"],
    domOverlay: { root: overlay },
  } as XRSessionInit);

  return request.then(
    async (session) => {
      overlay.classList.add("activa");
      hooks.onStart?.();
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1;
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType("local");
      renderer.domElement.className = "ra-canvas";
      document.body.append(renderer.domElement);

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = env;
      scene.environmentIntensity = 0.7;
      scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a58f, 1.2));
      const sun = new THREE.DirectionalLight(0xfff1de, 1.4);
      sun.position.set(0.6, 2, 0.8);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera();

      // Mueble centrado, con la base en el suelo (y = 0)
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -box.min.y, -center.z);
      const turn = new THREE.Group();
      const tag = measureLabel(measure);
      tag.position.y = size.y + 0.16;
      turn.add(blobShadow(size.x, size.z), model, tag);
      const holder = new THREE.Group();
      holder.matrixAutoUpdate = false;
      holder.visible = false;
      holder.add(turn);
      scene.add(holder);

      const reticle = new THREE.Mesh(
        new THREE.RingGeometry(0.11, 0.14, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
      );
      reticle.matrixAutoUpdate = false;
      reticle.visible = false;
      scene.add(reticle);

      await renderer.xr.setSession(session);
      const viewer = await session.requestReferenceSpace("viewer");
      const hitSource = await session.requestHitTestSource?.({ space: viewer });

      let placed = false;
      let anchor: XRAnchor | null = null;
      // Punto de suelo del último fotograma (un resultado de hit-test solo vale dentro de su fotograma)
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
        reticle.visible = false;
        placed = true;
        btnReplace.hidden = false;
        setHint("colocado");
        // Con anclas, ARCore mantiene el punto pegado al suelo real aunque corrija su mapa
        const transform = new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w });
        frame
          .createAnchor?.(transform, ref)
          ?.then((a) => {
            if (placed) anchor = a;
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
        if (!placed && hitSource) {
          const hits = frame.getHitTestResults(hitSource);
          const pose = hits[0]?.getPose(ref);
          if (pose) {
            const t = pose.transform.position;
            lastHit = new THREE.Vector3(t.x, t.y, t.z);
            reticle.matrix.fromArray(pose.transform.matrix);
            reticle.visible = true;
            setHint("listo");
          } else {
            lastHit = null;
            reticle.visible = false;
            setHint("buscando");
          }
        }
        if (placed && anchor && frame.trackedAnchors?.has(anchor)) {
          const ap = frame.getPose(anchor.anchorSpace, ref);
          if (ap) {
            holder.matrix.fromArray(ap.transform.matrix);
            holder.matrixWorldNeedsUpdate = true;
          }
        }
        renderer.render(scene, camera);
      });

      await new Promise<void>((resolve) => {
        session.addEventListener("end", () => {
          renderer.setAnimationLoop(null);
          hitSource?.cancel();
          anchor?.delete();
          env.dispose();
          pmrem.dispose();
          renderer.dispose();
          renderer.domElement.remove();
          overlay.remove();
          hooks.onEnd?.();
          resolve();
        });
      });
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
}
