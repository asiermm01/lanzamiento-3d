import { brand } from "../theme/brand";
import { type Config, describeConfig, formatEuros, parseConfig, priceOf, serializeConfig } from "./state";

export interface ConfiguratorUI {
  config: Config;
  angle: number;
  onChange: (cb: () => void) => void;
  setStatus: (msg: string) => void;
  bindActions: (a: { ar: () => Promise<void>; download: () => Promise<void> }) => void;
}

/** Enlaza el formulario accesible del configurador con el estado y la URL. */
export function setupConfigurator(form: HTMLFormElement): ConfiguratorUI {
  let config = parseConfig(location.search);
  let angle = 0;
  const listeners: (() => void)[] = [];
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const price = $("precio");
  const desc = $("descripcion");
  const status = $("estado");
  const angleInput = $<HTMLInputElement>("angulo");

  const sync = () => {
    for (const [name, value] of Object.entries({
      modules: String(config.modules),
      finish: config.finish,
      base: config.base,
    })) {
      const input = form.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
      if (input) input.checked = true;
    }
    price.textContent = formatEuros(priceOf(config));
    desc.textContent = describeConfig(config);
  };

  form.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === "modules") config = { ...config, modules: Number(t.value) as Config["modules"] };
    if (t.name === "finish") config = { ...config, finish: t.value as Config["finish"] };
    if (t.name === "base") config = { ...config, base: t.value as Config["base"] };
    if (t.type === "radio") {
      history.replaceState(null, "", serializeConfig(config) + location.hash);
      sync();
      for (const l of listeners) l();
    }
  });

  angleInput.addEventListener("input", () => {
    angle = Number(angleInput.value);
    angleInput.setAttribute("aria-valuetext", `${angle} grados`);
    for (const l of listeners) l();
  });

  $("copiar").addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}${serializeConfig(config)}#configura`;
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = "Enlace copiado. Quien lo abra verá esta misma configuración.";
    } catch {
      status.textContent = `Copia este enlace: ${url}`;
    }
  });

  sync();
  return {
    get config() {
      return config;
    },
    get angle() {
      return angle;
    },
    onChange: (cb) => listeners.push(cb),
    setStatus: (msg) => {
      status.textContent = msg;
    },
    bindActions: ({ ar, download }) => {
      $("ver-ra").addEventListener("click", () => void ar());
      $("descargar").addEventListener("click", () => void download());
    },
  };
}

export function arLabel(c: Config) {
  return `${brand.name} ${describeConfig(c)}`;
}
