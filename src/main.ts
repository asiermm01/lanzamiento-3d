import "@fontsource-variable/fraunces";
import "@fontsource-variable/inter";
import "./styles.css";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import { download, exportGlb, exportUsdz, openAR } from "./config/ar";
import { DEFAULT_CONFIG, heightCm, widthCm } from "./config/state";
import { arLabel, setupConfigurator } from "./config/ui";
import { primeWebXRSupport } from "./config/webxr";
import { isSoftwareRenderer, PORTRAIT_ASPECT, probeSoftwareGpu, Stage, webglAvailable } from "./scene/stage";
import { buildKeyframes, type Keyframe, snappedStateAt, stateAt } from "./story/keyframes";
import {
  BESIDE_TEXT,
  clearOfText,
  FINISH_ORDER,
  fitBesidePanel,
  POSES,
  type SceneState,
  SECTION_ORDER,
} from "./story/poses";
import { applyThemeToDocument, type BaseId, brand, type FinishId } from "./theme/brand";

gsap.registerPlugin(ScrollTrigger, SplitText);
applyThemeToDocument();

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const canvas = document.getElementById("escena") as HTMLCanvasElement;
const poster = document.querySelector<HTMLImageElement>(".poster");
const loader = document.getElementById("cargador") as HTMLElement;
const ui = setupConfigurator(document.getElementById("configurador") as HTMLFormElement);

// «Desliza para descubrirlo» sobra en cuanto se desliza
const onScroll = () => document.documentElement.toggleAttribute("data-avanza", window.scrollY > 40);
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

function showFallback(reason: string) {
  canvas.hidden = true;
  if (poster) poster.hidden = false;
  loader.hidden = true;
  loader.classList.add("done");
  document.documentElement.dataset.webgl = "no";
  ui.bindActions({
    ar: async () => ui.setStatus(reason),
    download: async () => ui.setStatus(reason),
  });
}

if (!webglAvailable()) {
  showFallback("Tu navegador no puede mostrar el modelo 3D. Prueba con otro navegador o dispositivo.");
} else {
  // El póster (render real del mismo encuadre) se ve al instante; el 3D lo sustituye sin que se note.
  // Con GPU real arranca en cuanto el navegador queda libre. Sin aceleración gráfica (render por CPU)
  // espera a la primera interacción para no bloquear la carga.
  // ?poster: modo para generar pósters y modelos (arranca ya y en calidad alta aunque no haya GPU)
  const posterMode = new URLSearchParams(location.search).has("poster");
  const softwareGpu = probeSoftwareGpu() && !posterMode;
  let booted = false;
  const go = () => {
    if (booted) return;
    booted = true;
    boot();
  };
  if (softwareGpu) {
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    const once = () => {
      for (const e of events) window.removeEventListener(e, once);
      go();
    };
    for (const e of events) window.addEventListener(e, once, { passive: true });
  } else {
    const start = () => {
      const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
        .requestIdleCallback;
      if (idle) idle(go, { timeout: 2500 });
      else setTimeout(go, 600);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
  }
}

function boot() {
  loader.hidden = false;
  const stage = new Stage(canvas);
  const sb = stage.sideboard;
  // Modo de captura (pósteres, modelos y vídeo): calidad alta fija
  if (new URLSearchParams(location.search).has("poster")) stage.adaptive = false;
  // Sin aceleración gráfica: calidad baja desde el inicio y sin animación de entrada continua
  const software = isSoftwareRenderer(stage.renderer) && !new URLSearchParams(location.search).has("poster");
  if (software) stage.setQuality("baja");
  // El póster ya muestra el encuadre final: el 3D empieza igual (sin acercamiento ni luz desde cero)
  // para que el relevo póster → 3D no tenga saltos. Solo se anima el texto de la portada.
  const animateIntro = false;
  // Móviles y tabletas: empiezan en calidad media (la resolución alta pesa mucho en GPU modestas)
  if (!software && window.matchMedia("(pointer: coarse)").matches) stage.setQuality("media");
  document.documentElement.dataset.webgl = "si";

  // --- Scroll suave (solo sin movimiento reducido)
  let lenis: Lenis | null = null;
  if (!reduced) {
    lenis = new Lenis({ lerp: 0.1 });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((t) => lenis?.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }

  // --- Fotogramas clave a partir de las secciones
  let frames: Keyframe[] = [];
  /** Fracción del ancho que ocupa el panel del configurador en pantallas anchas. */
  let panelRight = 0.4;
  const panel = document.querySelector<HTMLElement>("#configura .copy");
  const measure = () => {
    if (panel) panelRight = panel.getBoundingClientRect().right / window.innerWidth;
    const boxes = SECTION_ORDER.map((id) => {
      const el = document.getElementById(id) as HTMLElement;
      const r = el.getBoundingClientRect();
      return { id, top: r.top + window.scrollY, height: r.height };
    });
    const aspect = window.innerWidth / window.innerHeight;
    frames = buildKeyframes(boxes, window.innerHeight).map((f) =>
      aspect > PORTRAIT_ASPECT && BESIDE_TEXT.has(f.section)
        ? { ...f, state: clearOfText(f.state, aspect, panelRight) }
        : f,
    );
  };
  measure();
  // Igual que el lienzo: en táctil se ignoran los cambios solo de alto (barra del navegador)
  let measuredW = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.matchMedia("(pointer: coarse)").matches && window.innerWidth === measuredW) return;
    measuredW = window.innerWidth;
    measure();
  });
  document.fonts?.ready.then(measure);

  // --- Estado mostrado (amortiguado) y entrada
  const shown: SceneState = { ...(POSES.revelacion as SceneState) };
  const intro = { light: animateIntro ? 0 : 1, dolly: animateIntro ? 0.9 : 0 };
  let rotation = 0;
  let currentSection = "revelacion";

  const apply = (s: SceneState) => {
    const aspect = window.innerWidth / window.innerHeight;
    const shift = aspect > PORTRAIT_ASPECT ? s.shift : 0;
    // En vertical se desplaza el encuadre hacia abajo: el mueble queda en la mitad superior
    const lift = aspect <= PORTRAIT_ASPECT ? s.mlift : 0;
    // En vertical la cámara se aleja un 20 % para que quepa el mueble entero
    const far = aspect <= PORTRAIT_ASPECT ? s.mfar : 1;
    stage.target.set(s.tx + shift, s.ty + lift, s.tz);
    stage.camera.position.set(
      stage.target.x + (s.px - s.tx) * far,
      stage.target.y + (s.py - s.ty) * far,
      stage.target.z + (s.pz - s.tz) * far + intro.dolly,
    );
    if (Math.abs(stage.camera.fov - s.fov) > 0.01) {
      stage.camera.fov = s.fov;
      stage.camera.updateProjectionMatrix();
    }
    stage.key.intensity = 3.2 * s.light * intro.light;
    sb.setModules(s.modules);
    sb.setExplode(s.explode);
    const f = Math.min(Math.max(s.finish, 0), FINISH_ORDER.length - 1);
    const i = Math.floor(f);
    const from = FINISH_ORDER[i] ?? "roble";
    const to = FINISH_ORDER[Math.min(i + 1, FINISH_ORDER.length - 1)] ?? from;
    stage.wood.blend(from, to, f - i);
    stage.pivot.rotation.y = rotation;
    stage.invalidate();
  };

  const tick = (_time: number, deltaMs: number) => {
    const y = window.scrollY;
    const { state: target, section } = reduced ? snappedStateAt(frames, y) : stateAt(frames, y);
    currentSection = section;
    const inConfig = section === "configura";
    let goal: SceneState = { ...target };
    if (inConfig) {
      goal.modules = ui.config.modules;
      goal.finish = FINISH_ORDER.indexOf(ui.config.finish);
      goal.explode = 0;
      const aspect = window.innerWidth / window.innerHeight;
      if (aspect > PORTRAIT_ASPECT)
        goal = fitBesidePanel(goal, goal.modules * brand.dimensions.moduleWidth, aspect, panelRight);
    }
    const goalRotation = inConfig ? (ui.angle * Math.PI) / 180 : 0;
    // La base elegida solo se aplica en el configurador: el relato muestra siempre el diseño de
    // referencia (el mismo que el póster), aunque se llegue con un enlace compartido.
    const base = inConfig ? ui.config.base : DEFAULT_CONFIG.base;
    const baseChanged = base !== sb.base;
    if (baseChanged) sb.setBase(base);
    if (reduced) {
      Object.assign(shown, goal);
      rotation = goalRotation;
    } else {
      const k = 1 - Math.exp(-(deltaMs / 1000) * 5);
      // La base cambia de golpe: cuenta como movimiento o, con todo quieto, no se volvería a dibujar
      let moving = baseChanged;
      for (const key of Object.keys(goal) as (keyof SceneState)[]) {
        const d = goal[key] - shown[key];
        if (Math.abs(d) > 1e-4) moving = true;
        shown[key] += d * k;
      }
      const dr = goalRotation - rotation;
      if (Math.abs(dr) > 1e-4) moving = true;
      rotation += dr * k;
      if (!moving && !introRunning) return;
    }
    apply(shown);
  };
  let introRunning = animateIntro;
  gsap.ticker.add(tick);
  ui.onChange(() => stage.invalidate());

  // --- Carga y entrada
  apply(shown);
  stage.start();
  gsap.to(".loader-bar", { scaleX: 1, duration: reduced ? 0 : 0.6, ease: "power2.out" });
  loader.classList.add("done");
  if (animateIntro) {
    gsap
      .timeline({ delay: 0.3, onComplete: () => (introRunning = false) })
      .to(intro, { light: 1, duration: 2.2, ease: "power2.inOut" }, 0)
      .to(intro, { dolly: 0, duration: 2.6, ease: "power3.out" }, 0);
  }
  if (!reduced) {
    for (const h of document.querySelectorAll<HTMLElement>("section:not(.hero) h2")) {
      const split = SplitText.create(h, { type: "lines", mask: "lines", linesClass: "linea", aria: "auto" });
      gsap.from(split.lines, {
        yPercent: 120,
        duration: 0.9,
        stagger: 0.08,
        ease: "power3.out",
        scrollTrigger: { trigger: h, start: "top 85%" },
      });
    }
  }

  // --- Acciones del configurador
  /** Salta al final de la transición: si se exporta justo tras elegir, el modelo saldría a medio cambiar. */
  const settle = () => {
    Object.assign(shown, {
      modules: ui.config.modules,
      finish: FINISH_ORDER.indexOf(ui.config.finish),
      explode: 0,
    });
    sb.setBase(ui.config.base);
    apply(shown);
  };
  primeWebXRSupport();
  let arNative = true;
  ui.bindActions({
    ar: async () => {
      ui.setStatus("");
      // Mueble sin el giro del configurador: en RA se gira deslizando
      const model = () => {
        settle();
        const r = stage.pivot.rotation.y;
        stage.pivot.rotation.y = 0;
        stage.pivot.updateMatrixWorld(true);
        const m = sb.exportSnapshot();
        stage.pivot.rotation.y = r;
        stage.pivot.updateMatrixWorld(true);
        return m;
      };
      const route = openAR(
        ui.config,
        arLabel(ui.config),
        `${widthCm(ui.config)} × ${Math.round(brand.dimensions.depth * 100)} × ${heightCm(ui.config)} cm · tamaño real`,
        model,
        {
          onStart: () => stage.stop(),
          onEnd: () => {
            stage.start();
            stage.invalidate();
          },
          onError: (m) => ui.setStatus(m),
        },
        arNative,
      );
      if (route === "ninguna")
        ui.setStatus(
          "La realidad aumentada funciona en móviles compatibles (Android con ARCore o iPhone). Copia el enlace y ábrelo en tu móvil.",
        );
    },
    download: async () => {
      ui.setStatus("Generando el modelo 3D…");
      try {
        settle();
        const blob = await exportGlb(sb.exportSnapshot());
        download(blob, `${brand.product.toLowerCase()}-${ui.config.modules}-modulos-${ui.config.finish}.glb`);
        ui.setStatus(`Modelo descargado (${Math.round(blob.size / 1024)} KB, formato GLB).`);
      } catch {
        ui.setStatus("No se pudo generar el modelo. Comprueba tu conexión y vuelve a pulsar «Descargar modelo 3D».");
      }
    },
  });

  // Si Android no puede abrir el visor nativo, Chrome vuelve a la página cambiando solo el #
  // (sin recargar): se avisa y el siguiente intento usa la RA del navegador.
  const nativeArFailed = () => {
    if (location.hash !== "#ra-no-disponible") return;
    history.replaceState(null, "", location.pathname + location.search);
    arNative = false;
    ui.setStatus("No se pudo abrir el visor de RA de Google en este móvil.");
  };
  window.addEventListener("hashchange", nativeArFailed);
  nativeArFailed();

  stage.onQualityChange = (q) => {
    document.documentElement.dataset.calidad = q;
  };

  // Exponer para pruebas automatizadas y para scripts/export-models.mjs
  (window as unknown as { __ritmo: object }).__ritmo = {
    /** Fuerza un nivel de calidad (pruebas de la degradación adaptativa). */
    setQuality: (q: "alta" | "media" | "baja") => stage.setQuality(q),
    /** Base visible ahora mismo en la escena. */
    base: () => (sb.baseHeight === brand.dimensions.legHeight ? "patas" : "zocalo"),
    /** Exporta una configuración concreta (GLB o USDZ) en base64, sin alterar la escena visible. */
    async exportModel(c: { modules: 2 | 3 | 4; finish: FinishId; base: BaseId }, format: "glb" | "usdz") {
      const prev = {
        modules: sb.width / brand.dimensions.moduleWidth,
        base: sb.baseHeight === brand.dimensions.legHeight ? "patas" : "zocalo",
      };
      sb.setModules(c.modules);
      sb.setBase(c.base);
      stage.wood.set(c.finish);
      const snap = sb.exportSnapshot();
      const blob = format === "glb" ? await exportGlb(snap) : await exportUsdz(snap);
      sb.setModules(prev.modules);
      sb.setBase(prev.base as BaseId);
      stage.invalidate();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    stage,
    get section() {
      return currentSection;
    },
    lenis,
  };
}
