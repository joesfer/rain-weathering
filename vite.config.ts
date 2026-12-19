import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    // Listen on all interfaces so the page can be reached from a phone.
    host: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
