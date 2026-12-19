import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    // Listen on all interfaces so the page can be reached from a phone.
    host: true,
    // Accept requests proxied by `tailscale serve`, which gives the page an
    // HTTPS address on the tailnet; WebGPU needs a secure context.
    allowedHosts: ['.ts.net'],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
