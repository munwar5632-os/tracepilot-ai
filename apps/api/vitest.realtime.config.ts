import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/realtime/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 25000,
    hookTimeout: 20000,
    clearMocks: true,
  },
});
