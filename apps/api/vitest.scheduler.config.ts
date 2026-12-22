import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/scheduler/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 20000,
    clearMocks: true,
  },
});
