import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    // Later batches share one test database; run files serially to avoid clobbering.
    fileParallelism: false,
  },
});
