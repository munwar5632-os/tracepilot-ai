import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: [
      'tests/db/**',
      'tests/auth/**',
      'tests/email/**',
      'tests/rbac/**',
      'tests/workspaces/**',
      'tests/monitoring/**',
      'tests/scheduler/**',
      'tests/realtime/**',
      'tests/logs/**',
      'tests/metrics/**',
      'tests/incidents/**',
      'tests/investigations/**',
      'tests/knowledge/**',
      'tests/mcp/**',
      'tests/assistant/**',
      'tests/notifications/**',
    ],
    clearMocks: true,
  },
});
