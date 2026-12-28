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

### Tercera prueba en el Oppo (14 dic 2026, noche)

- Scroll del configurador: la hoja fija de 170vh con scroll interno se soltaba al final y tapaba el mueble, y competía con el scroll de la página. Ahora es una sección de una pantalla (100svh) con un panel compacto sin scroll interno (opciones en filas horizontales, títulos de grupo solo para lectores de pantalla). Comprobado a 360×720, 412×800 y 412×915.
- Un `fieldset` con filas sin salto ensanchaba la página a ~570 px y el móvil alejaba todo el diseño: `min-width: 0` y `overflow-x: clip` en body.
- La capa 3D mide 100lvh y en táctil se ignoran los cambios solo de alto (barra del navegador), para que el encuadre no salte al hacer scroll.
- RA en Android: Scene Viewer a través de ARCore (`mode=ar_only`, `package=com.google.ar.core`). Si no abre, Chrome vuelve cambiando solo el # (sin recargar): ahora se detecta con `hashchange`, se avisa y el siguiente toque usa la RA del navegador (WebXR).

### RA propia con WebXR (14 dic 2026, noche)

- Diagnóstico en el Oppo con `public/prueba-ra.html` (temporal): Scene Viewer se abre y se cierra al instante incluso con el modelo de ejemplo de Google (Avocado), y por ARCore no se abre nada. El visor de Google no funciona en ese móvil; el modelo no es la causa (pasa el validador oficial de glTF sin errores).
- Nueva RA propia en `src/config/webxr.ts` (Three.js + WebXR): anillo de suelo, toque para colocar, ancla de ARCore (o punto fijo sin anclas), deslizar para girar, Recolocar, Salir, sombra suave y escala 1:1. La sesión se pide de forma síncrona dentro del toque (test e2e con WebXR simulado que lo comprueba).
- Orden de rutas: iOS → Quick Look; WebXR disponible → RA propia; Android sin WebXR → Scene Viewer; resto → mensaje. Fuera `@google/model-viewer`.
- Pendiente: confirmar en el Oppo que el mueble se queda fijo.
- Probado en el Oppo: la RA propia funciona y el mueble se queda fijo. Medidas verificadas: los modelos están a escala 1:1 (181 × 74,5 × 46 cm con 3 módulos). Añadida etiqueta flotante con las medidas («180 × 45 × 75 cm · tamaño real»). Sin escalado libre, decisión del cliente. Borrada la página de diagnóstico.

### Vídeo de demostración (15 dic 2026, sesión autónoma)

- `docs/media/ritmo-demo-escritorio.mp4` (1920×1080, 18,3 s, 2,4 MB) y `docs/media/ritmo-demo-movil.mp4` (1080×1920, 2,2 MB). Enlazados en el README; no se publican en la web (están fuera de `public/`).
- `scripts/film.mjs`: grabación con el reloj simulado de Playwright. En modo `?poster` la calidad adaptativa queda desactivada (`stage.adaptive = false`) para que el reloj simulado no la baje.
- Grabados con render por CPU (SwiftShader). [PROBABLE] Con GPU real las sombras son algo más suaves; si quieres la versión definitiva para el caso de estudio, grábalo en tu PC con el mismo script.

## Caso de estudio y correcciones (16 dic 2026, sesión autónoma)

- `caso/`: página del caso de estudio, enlazada desde el pie de la landing. Estática, sin JavaScript. Capturas regenerables con `scripts/caso-capturas.mjs`. Test e2e propio (carga, ancho en móvil y axe).
- Afirmaciones retiradas por no estar demostradas: «menos de 4 horas» para adaptar la demo, que las dudas «provocan devoluciones» y que estos lanzamientos «venden».
- Corregido: en el configurador de escritorio, con 4 módulos el panel tapaba parte del mueble. Ahora la cámara se ajusta al ancho elegido (`fitBesidePanel`, con test a 1024, 1280, 1440 y 1920 px).
- Corregido: la animación de los titulares cortaba la parte baja de la «g».
- Corregido: README y CREDITS aún citaban model-viewer y unos umbrales de calidad antiguos.
- Pendiente de Asier: aprobar el texto del caso, sobre todo «Cómo trabajé»; probar Quick Look en un iPhone.

## Repaso de diseño y lógica (16 dic 2026, sesión autónoma)

- Texto y mueble ya no se pisan en ninguna sección: `clearOfText` desplaza o aleja la cámara lo justo (test de 1024 a 2560 px). En la portada, el título se ajusta al hueco libre.
- Tabletas en vertical y ventanas casi cuadradas usan la composición de móvil (`PORTRAIT_ASPECT`). Antes el texto tapaba el mueble, también en el configurador.
- Configurador: opciones en columnas iguales. Se ven todas en móvil, sin deslizar, y en 1440×900 el precio y los botones caben en pantalla (el panel baja de 1041 a 790 px).
- Móvil: enlace «Configura» en la cabecera; el aviso de demo se va con la portada y deja de tapar el precio.
- «Reserva tu Ritmo» pasa a «Configura el tuyo»: no hay reservas y el enlace lleva al configurador.
- Descargar o abrir la RA justo después de elegir exportaba el mueble a medio cambiar. Corregido, con test. Si la exportación falla, se avisa.
- Metadatos para compartir completos (tamaño de imagen, URL canónica, tarjeta grande).
- Capturas del caso y vídeos regenerados con el diseño nuevo.
- Tests: 32 en verde (4 nuevos).

## Realidad aumentada, veta y repaso (28 dic 2026)

Realidad aumentada (`src/ar/`):
- **Suelo:** antes solo servía un plano ya confirmado por ARCore justo en el centro de la pantalla. Ahora cuatro rayos buscan planos y también puntos sueltos (llegan antes), y una vez conocida la altura el suelo se trata como infinito: el anillo no se pierde. Paredes y mesas se descartan. Si el nivel era provisional, se corrige solo al confirmarse el plano.
- **Ayuda:** los mensajes explican qué hacer si tarda (más luz, suelo con dibujo) o si se apunta demasiado alto.
- **Aspecto:** luz estimada de la habitación (WebXR Lighting Estimation), sombra proyectada y de contacto, madera a escala real con la veta a lo largo de cada pieza y estrías con fondo oscuro. De lejos las estrías se suavizan para que no centelleen. Resolución de dibujo más alta.
- La etiqueta de medidas se retira a los 5 s.
- **Sesión:** salir mientras se prepara ya no deja la capa pegada; si algo falla a mitad, se avisa.
- Pruebas: `suelo.ts` con tests de unidad y sesión completa emulada con IWER (`test/e2e.test.ts`).
- **Pendiente: probarlo en el Oppo.** El emulador no reproduce la cámara, ARCore ni la GPU del móvil. No hay oclusión: una persona delante del mueble no lo tapa.

Resto:
- La veta de tapa y zócalo corría cruzada y estirada. Corregida; pósteres, 36 modelos, capturas y vídeos regenerados.
- Móvil: la ficha técnica tapa el mueble (antes quedaba un borrón detrás del texto) y el aviso de demo pasa por debajo del menú.
- El enlace del pie usa los colores de la marca.
- Cambiar solo la base (zócalo o patas) podía no dibujarse hasta tocar otra cosa. Corregido, con test.
- Tests: 38 en verde.
- Lighthouse en la integración continua: mediana de tres medidas, porque una sola variaba entre 83 y 92 en móvil. Los mínimos no cambian.
- La escena de RA se descarga aparte y solo en móviles compatibles.
- PageSpeed Insights repetido tras publicar (28 dic): 100/100/100/100 en móvil (LCP 0,9 s) y escritorio (0,2 s).

## Realidad aumentada: medir bien el suelo (28 dic 2026, noche)

Prueba de Asier en el Oppo: el mueble salía flotando o enorme. Causa: los cambios de esa tarde aceptaban puntos sueltos, o una mesa vista en un solo fotograma, como suelo; y al corregir solo movían el mueble en vertical si el error era menor de 25 cm.

- `src/ar/suelo.ts` rehecho. Una superficie solo vale si se mantiene, ocupa espacio y se ha mirado desde varios sitios. Cuanto más cerca del móvil está, más se espera por si es una mesa.
- Fuentes: planos de ARCore, mapa de profundidad (si el móvil lo da) y, en último caso, puntos sueltos con condiciones estrictas.
- Si la altura se corrige, se recalcula el punto señalado: el mueble baja **y se aleja**, y recupera su tamaño aparente.
- Se descartan los fotogramas en los que ARCore ha perdido la posición. «Recolocar» mide de nuevo.
- Simulación de 300 sesiones por caso (ruido supuesto, no medido): con una mesa delante, el error final pasa de 73 cm y el doble de tamaño a 0 cm. Sin planos ni profundidad, un suelo liso puede no detectarse.
- Diagnóstico en el móvil: `?ra-datos` en la dirección enseña fuente, altura, movimiento y fps.
- **Pendiente: confirmar en el Oppo.**
