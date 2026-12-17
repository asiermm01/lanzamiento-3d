# Adaptar la demo a otra marca

Objetivo: menos de 4 horas. Es una estimación sin comprobar: los tiempos de cada paso se medirán con la primera adaptación real.

1. **Marca** (15 min) · `src/theme/brand.ts`: `name`, `product`, `productType`, `colors`, `fonts`.
   Comprueba contrastes con `npm test` (el test de paleta falla si no se cumple WCAG AA).
2. **Logotipo** (10 min) · sustituye `public/brand/lindero.svg` y `favicon.svg` (mismo nombre o actualiza `index.html`).
3. **Textos** (45 min) · `index.html`: titulares y párrafos de cada sección. Mantén los `id` de sección.
4. **Producto** (1–2 h):
   - Mismo tipo de mueble: ajusta `dimensions`, `finishes` (color base, veta, rugosidad, barniz) y `pricing`.
   - Otro mueble: crea una clase con la misma interfaz que `Sideboard` (`setModules`, `setExplode`, `setBase`,
     `exportSnapshot`) o carga un GLB del cliente con `GLTFLoader` y anima sus piezas por nombre.
5. **Encuadres** (30 min) · `src/story/poses.ts`: posición de cámara, objetivo y desplazamiento por sección.
   Revisa con `node scripts/shots.mjs`.
6. **Póster** (5 min) · `npm run build && node scripts/poster.mjs`.
7. **Verificar** · `npm run build && npm test` (accesibilidad, configurador, exportación y modo sin WebGL).
