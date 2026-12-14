# Estado de las tareas LAN (sesión autónoma, 14 dic 2026)

| Tarea | Estado | Qué se hizo | Qué falta |
|---|---|---|---|
| LAN-01 Brief | ✅ | Producto (aparador modular Ritmo), marca ficticia Lindero, público, estructura, métricas. En Notion. | Validar contigo el concepto. |
| LAN-02 Identidad | 🟡 | Dirección base en código: logotipo SVG, paleta con contrastes testados, Fraunces + Inter, principios de motion y tema intercambiable. | Diseñar la identidad en Illustrator y Figma (o aprobar la base). |
| LAN-03 Modelo 3D | ✅ | Modelo paramétrico por código: 2–4 módulos, acanalado con normales analíticas, despiece, base de zócalo o patas, veta procedural. 0 € y sin licencias. | — |
| LAN-04 Storyboard | 🟡 | Storyboard de 7 secciones en Notion e implementado. | Llevarlo a Figma (móvil y escritorio) contigo. |
| LAN-05 Escena y rendimiento | ✅ | Escena con luz rasante y sombras suaves, render bajo demanda, calidad adaptativa, detección de GPU por software, póster como mejora progresiva, versión sin WebGL. | Medir fps en un móvil real. |
| LAN-06 Narrativa | ✅ | Interpolación de cámara, acabados, módulos y despiece según el scroll, con amortiguación; Lenis; SplitText; foco y teclado; modo de movimiento reducido. | Ajustes finos de dirección de arte contigo. |
| LAN-07 Configurador y RA | 🟡 | Configurador accesible (tamaño, acabado, base, giro), precio, URL compartible, descarga GLB y RA con model-viewer (GLB y USDZ generados en el navegador). | Probar la RA en Android e iOS reales. |
| LAN-08 Pulido y publicación | 🟡 | Lighthouse móvil 92/100/100/100 y escritorio 100/100/100/100; axe sin violaciones; metadatos OG; robots.txt. | Publicar en Cloudflare Pages o GitHub Pages (necesita tu aprobación y tu cuenta). |
| LAN-09 Caso de estudio | 🟡 | THEME.md (adaptar a otra marca en menos de 4 h) y borrador del caso de estudio en Notion. | Vídeo del proceso y publicación. |

Verificación al cierre: `npm run build` + `npm test` → 22 tests en verde (unitarios y e2e con Chromium real y axe).

## Decisiones del 14 dic 2026 (sesión guiada)

- Marca «Lindero» y producto «Ritmo» aprobados. La identidad base se pulirá en Figma (bloque E).
- Repositorio público (pieza de portfolio).
- Integración continua y despliegue gratuito en GitHub Pages (`.github/workflows/ci.yml`): build, tests con Chrome real y axe, y Lighthouse con umbrales mínimos (móvil 85/95/95/90, escritorio 90/95/95/90). El despliegue solo se activa cuando se habilitan las Pages del repositorio.
- **Publicada** en https://asiermm01.github.io/lanzamiento-3d/ (GitHub Pages, 0 €). PageSpeed Insights en producción: móvil 100/100/100/100 (LCP 0,9 s) y escritorio 100/100/100/100. 60 fps en PC con GPU.

## Ajustes tras la prueba en un Oppo Reno4 Z (Android), 14 dic 2026

- Relevo póster → 3D sin salto: encuadre con campo de visión horizontal constante en vertical y sin animación de acercamiento inicial; póster regenerado en calidad alta.
- Fluidez: en móvil se empieza en calidad media y se baja antes (por debajo de 45 fps a media, de 30 a baja).
- Portada en móvil: fondo difuminado tras el texto.
- Configurador en móvil: hoja inferior fija y mueble encuadrado en la mitad superior.
- RA: modelos pregenerados (18 configuraciones en GLB y USDZ, `public/models/`, `scripts/export-models.mjs`) para usar Scene Viewer (Android) y Quick Look (iOS), más estables que WebXR.

### Segunda prueba en el Oppo (14 dic 2026, noche)

- Corregido: al bajar la calidad en marcha (sin sombras) los shaders no se recompilaban y el mueble desaparecía para siempre (errores GL_INVALID_OPERATION). Ahora se recompilan; test e2e de regresión.
- Corregido: la portada aplicaba la base del enlace compartido (patas) y no coincidía con el póster (zócalo). La base elegida solo se aplica en el configurador; test e2e.
- RA: en Android se abre Scene Viewer con un intent lanzado dentro del propio toque (sin esperas); en iOS, Quick Look con un enlace rel="ar". Si falta la app, Chrome vuelve con #ra-no-disponible y se explica. Pendiente de confirmar en un móvil real.
