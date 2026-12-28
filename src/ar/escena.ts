import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { FinishId } from "../theme/brand";
import { dressForAr } from "./madera";

/** Lo que ARCore estima de la luz de la habitación (XRLightEstimate). */
export type LightEstimate = {
  sphericalHarmonicsCoefficients: Float32Array;
  primaryLightDirection: { x: number; y: number; z: number };
  primaryLightIntensity: { x: number; y: number; z: number };
};

/** Oscuridad donde el mueble toca el suelo: lo que más ayuda a que no parezca flotar. */
function contactShadow(model: THREE.Object3D, size: THREE.Vector3) {
  const margin = 0.35;
  const w = size.x + margin * 2;
  const d = size.z + margin * 2;
  const px = 512 / w;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = Math.round(d * px);
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const rect = (b: THREE.Box3) =>
    ctx.fillRect((b.min.x + w / 2) * px, (b.min.z + d / 2) * px, (b.max.x - b.min.x) * px, (b.max.z - b.min.z) * px);
  // Penumbra amplia de todo el volumen y, encima, el contacto de zócalo o patas
  ctx.filter = `blur(${0.09 * px}px)`;
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  rect(new THREE.Box3(new THREE.Vector3(-size.x / 2, 0, -size.z / 2), new THREE.Vector3(size.x / 2, 0, size.z / 2)));
  ctx.filter = `blur(${0.012 * px}px)`;
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  for (const o of model.children) {
    const b = new THREE.Box3().setFromObject(o);
    if (b.min.y < 0.02) rect(b.expandByScalar(0.006));
  }
  const map = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.position.y = 0.002;
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * Escena de la RA: mueble, luz de la habitación y sombras. No sabe nada de WebXR, así que se puede
 * dibujar también en una página normal para revisar el aspecto.
 */
export class ArScene {
  readonly scene = new THREE.Scene();
  /** Posición en la habitación (la fija el ancla). */
  readonly holder = new THREE.Group();
  /** Ajuste fino de altura de todo el conjunto. */
  readonly lift = new THREE.Group();
  /** Giro del mueble. */
  readonly turn = new THREE.Group();
  readonly height: number;
  private key = new THREE.DirectionalLight(0xfffaf4, 1.9);
  private probe = new THREE.LightProbe();
  private env: THREE.WebGLRenderTarget;
  private undress: () => void;
  private contact: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private estimated = false;
  private shadowDir = new THREE.Vector3();

  constructor(
    private renderer: THREE.WebGLRenderer,
    model: THREE.Object3D,
    finish: FinishId,
  ) {
    // La cámara ya entrega una imagen revelada: un mapeo neutro conserva el color de la madera
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Las sombras solo se recalculan al colocar, girar o cambiar la luz
    renderer.shadowMap.autoUpdate = false;

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.55;
    this.probe.intensity = 0;

    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.height = size.y;
    // Mueble centrado y con la base en y = 0
    model.position.set(-center.x, -box.min.y, -center.z);
    model.updateMatrixWorld(true);
    this.undress = dressForAr(model, finish);
    this.contact = contactShadow(model, size);

    const reach = Math.hypot(size.x, size.z) / 2 + 0.5;
    const s = this.key.shadow;
    s.mapSize.set(1024, 1024);
    s.camera.left = s.camera.bottom = -reach;
    s.camera.right = s.camera.top = reach;
    s.camera.near = 0.5;
    s.camera.far = 6;
    s.bias = -0.0005;
    s.normalBias = 0.01;
    s.radius = 5;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(reach * 4, reach * 4).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.26 }),
    );
    ground.position.y = 0.001;
    ground.receiveShadow = true;
    ground.renderOrder = -2;

    this.turn.add(this.contact, model);
    this.holder.matrixAutoUpdate = false;
    this.holder.visible = false;
    // La luz cuelga del soporte y no del giro: al girar el mueble, la sombra sigue viniendo del mismo lado
    this.lift.add(this.turn, ground, this.key, this.key.target);
    this.holder.add(this.lift);
    this.scene.add(this.holder, this.probe);
    this.aim(new THREE.Vector3(0.45, 1, 0.55));
  }

  /** Dirección de la luz principal en el espacio del mueble, siempre desde arriba. */
  private aim(dir: THREE.Vector3) {
    const d = dir.clone().normalize();
    d.y = Math.max(d.y, 0.72);
    d.normalize();
    if (this.shadowDir.distanceTo(d) < 0.04) return;
    this.shadowDir.copy(d);
    this.key.position.copy(d).multiplyScalar(3);
    this.refreshShadow();
  }

  refreshShadow() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Acerca la luz de la escena a la de la habitación, poco a poco para que no parpadee. */
  applyLight(e: LightEstimate) {
    const k = this.estimated ? 0.06 : 1;
    this.estimated = true;
    const sh = e.sphericalHarmonicsCoefficients;
    this.probe.sh.coefficients.forEach((c, i) => {
      c.lerp(new THREE.Vector3(sh[i * 3], sh[i * 3 + 1], sh[i * 3 + 2]), k);
    });
    this.probe.intensity = 0.8;
    const c0 = this.probe.sh.coefficients[0] as THREE.Vector3;
    const ambient = 0.282 * (0.2126 * c0.x + 0.7152 * c0.y + 0.0722 * c0.z);
    const mix = (a: number, b: number) => a + (b - a) * k;
    this.scene.environmentIntensity = mix(
      this.scene.environmentIntensity,
      THREE.MathUtils.clamp(ambient * 0.45, 0.22, 0.5),
    );
    const i = e.primaryLightIntensity;
    const peak = Math.max(i.x, i.y, i.z, 1e-3);
    this.key.color.lerp(new THREE.Color(i.x / peak, i.y / peak, i.z / peak), k);
    // Límites: una lectura extrema no debe quemar el mueble ni dejarlo sin volumen
    this.key.intensity = mix(this.key.intensity, THREE.MathUtils.clamp(peak, 0.5, 3));
    const d = e.primaryLightDirection;
    const local = new THREE.Vector3(d.x, d.y, d.z).transformDirection(this.holder.matrixWorld.clone().invert());
    this.aim(this.shadowDir.clone().lerp(local, k));
  }

  dispose() {
    this.undress();
    this.contact.geometry.dispose();
    this.contact.material.map?.dispose();
    this.contact.material.dispose();
    this.key.shadow.map?.dispose();
    this.env.dispose();
  }
}
