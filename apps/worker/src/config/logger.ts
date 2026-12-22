import pino, { type Logger } from 'pino';
import type { WorkerEnv } from './env.js';

export function createLogger(
  env: Pick<WorkerEnv, 'LOG_LEVEL' | 'LOG_PRETTY' | 'NODE_ENV'>,
): Logger {
  const usePretty = env.LOG_PRETTY && env.NODE_ENV !== 'test' && env.NODE_ENV !== 'production';

  return pino({
    name: 'tracepilot-worker',
    level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    redact: {
      paths: ['*.password', '*.token', '*.secret', '*.redisUrl'],
      censor: '[REDACTED]',
    },
    ...(usePretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  });
}
