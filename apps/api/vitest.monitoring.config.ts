import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/monitoring/**/*.integration.test.ts'],
    clearMocks: true,
    pool: 'forks',
    fileParallelism: false,
    maxConcurrency: 1,
    testTimeout: 30000,
    hookTimeout: 25000,
  },
});
