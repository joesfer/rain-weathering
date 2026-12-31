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
    rolldownOptions: { input: { rivulets: `${import.meta.dirname}/rivulets.html` } },
  },
  server: { host: true, allowedHosts: ['.ts.net'] },
});
