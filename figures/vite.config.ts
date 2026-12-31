import { defineConfig } from 'vite';

/** Builds the write-up's figures: one page each, to embed in an iframe. */
export default defineConfig({
  root: import.meta.dirname,
  // Relative links, so the build works from any folder of any host.
  base: './',
  worker: { format: 'es' },
  build: {
    outDir: '../dist/figures',
    emptyOutDir: true,
    rolldownOptions: { input: ['index', 'sampling', 'rain', 'flow', 'dips', 'rivulets', 'layers', 'moss'].map((page) => `${import.meta.dirname}/${page}.html`) },
  },
  server: { host: true, allowedHosts: ['.ts.net'] },
});
