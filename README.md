# Ritmo · Landing de lanzamiento 3D (demo de portfolio)

**Web publicada:** https://asiermm01.github.io/lanzamiento-3d/

Lanzamiento del aparador modular **Ritmo** de **Lindero** (marca ficticia): narrativa con scroll,
modelo 3D **generado por código** (sin recursos de terceros), configurador con precio y enlace
compartible, exportación a GLB y realidad aumentada en móvil.

> Demo de portfolio. Lindero y Ritmo no existen; no se realizan pedidos.

**Caso de estudio:** `caso/` (se publica en `/lanzamiento-3d/caso/`). Capturas: `node scripts/caso-capturas.mjs`.

## Vídeo de demostración

- [Escritorio, 1920×1080, 18 s](docs/media/ritmo-demo-escritorio.mp4)
- [Móvil vertical, 1080×1920, 18 s](docs/media/ritmo-demo-movil.mp4)

Recorrido por las secciones y el configurador (4 módulos, nogal, patas, salvia y giro). Se graban con `node scripts/film.mjs escritorio|movil`: Chrome sin pantalla con un reloj simulado que avanza 1/30 s por fotograma, de modo que el vídeo sale fluido aunque el render sea por CPU. Después: `ffmpeg -framerate 30 -i out/film-escritorio/%04d.jpg -c:v libx264 -preset veryfast -crf 23 -pix_fmt yuv420p -movflags +faststart salida.mp4`.

## Stack (todo gratuito)

- Vite + TypeScript, Three.js 0.183, GSAP 3 (ScrollTrigger, SplitText) y Lenis.
- Tipografías Fraunces e Inter (OFL) autoalojadas con Fontsource.
- Realidad aumentada: sesión WebXR propia (Android con ARCore), Quick Look (iPhone) y Scene Viewer como alternativa.
- Tests: Vitest + Playwright + axe-core. Medición: Lighthouse.

## Arrancar

```bash
npm install
npm run dev        # desarrollo
npm run build      # tsc + build de producción en dist/
npm test           # unitarios + e2e (el e2e necesita `npm run build` y Chrome/Chromium)
```

Scripts auxiliares:
- `node scripts/shots.mjs [secciones] [desk|movil]`: capturas de cada sección en `out/`.
- `node scripts/poster.mjs`: regenera `public/poster.jpg` y `public/poster-movil.jpg` a partir del render real.

## Arquitectura

| Archivo | Qué hace |
|---|---|
| `src/theme/brand.ts` | **Tema intercambiable**: colores, tipografías, textos de marca, acabados, medidas y precios |
| `src/model/sideboard.ts` | Aparador paramétrico: módulos continuos 2–4, despiece 0–1, base intercambiable, exportación |
| `src/model/materials.ts` | Veta de madera generada en canvas y material con mezcla continua entre acabados |
| `src/scene/stage.ts` | Escena, luz rasante, sombras, render bajo demanda y calidad adaptativa |
| `src/story/poses.ts` · `keyframes.ts` | Poses de cámara por sección y su interpolación según el scroll |
| `src/config/*` | Estado del configurador (URL), precio, UI accesible, exportación GLB/USDZ y RA |
| `src/main.ts` | Arranque, mejora progresiva y animaciones |

## Decisiones de rendimiento y accesibilidad

- **Mejora progresiva**: el póster (render real del mismo encuadre) se ve al instante. Con GPU, el 3D
  arranca cuando el navegador queda libre y sustituye al póster con un fundido. **Sin aceleración gráfica**
  (render por CPU) el 3D espera a la primera interacción y arranca en calidad baja y sin animación de entrada.
- **Render bajo demanda**: solo se dibuja cuando algo cambia (ahorra batería).
- **Calidad adaptativa**: por debajo de 45 fps pasa a calidad media y por debajo de 30, a baja. En móvil empieza en media.
- **Contenido real en HTML**: el 3D es decorativo (`aria-hidden`), salvo el configurador, que usa controles nativos.
- **Movimiento reducido**: sin scroll suave ni animaciones; la cámara salta entre poses.
- **Sin WebGL**: póster estático y mensajes claros en las acciones 3D.

## Medidas en producción (PageSpeed Insights, 14 dic 2026)

| | Rendimiento | Accesibilidad | Buenas prácticas | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| Móvil (Moto G Power emulado, 4G lenta) | 100 | 100 | 100 | 100 | 0,9 s | 0 ms | 0,002 |
| Escritorio | 100 | 100 | 100 | 100 | 0,2 s | 0 ms | 0,007 |

Fluidez real en un PC con GPU (RTX 4070, Chrome): 60 fps de media recorriendo toda la página, peor fotograma 16,9 ms.

## Medidas en local (entorno sin GPU)

- Lighthouse móvil: rendimiento 92 · accesibilidad 100 · buenas prácticas 100 · SEO 100.
- Lighthouse escritorio: 100 · 100 · 100 · 100.
- Peso total de la carga inicial: ~330 KB. Los exportadores solo se cargan si se usan.
- axe-core WCAG 2.1 A/AA: 0 violaciones en escritorio y en móvil con movimiento reducido.

RA probada en un Oppo Reno4 Z (Android) antes de los cambios del 28 de diciembre; la versión actual, en un emulador de WebXR. Pendiente: repetirla en el móvil, medir fps en gama media y probar en un iPhone real.

Adaptar la demo a otra marca: ver [THEME.md](THEME.md). Créditos y licencias: [CREDITS.md](CREDITS.md).
