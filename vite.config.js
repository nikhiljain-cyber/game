import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5173, open: true },
  build: {
    outDir: 'dist',
    target: 'esnext',
    // Three.js' tree-shaken core is a single ~560 kB module (~144 kB gzip).
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/three/')) return;
          return id.includes('/examples/jsm/') ? 'three-addons' : 'three-core';
        }
      }
    }
  }
});
