import { defineConfig } from 'vitest/config';

// Node-only unit tests for the app: no DOM, so components are exercised manually.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
