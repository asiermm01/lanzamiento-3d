import { defineConfig } from "vite";

export default defineConfig({
  // En GitHub Pages el sitio vive en /<repo>/; en local y en otros alojamientos, en /
  base: process.env.BASE_PATH ?? "/",
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: { index: "index.html", caso: "caso/index.html" },
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three/build")) return "three";
          if (id.includes("node_modules/gsap") || id.includes("node_modules/lenis")) return "gsap";
          return undefined;
        },
      },
    },
  },
});
