import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/db/**/*.integration.test.ts'],
    clearMocks: true,
    pool: 'forks',
    fileParallelism: false,
    maxConcurrency: 1,
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
