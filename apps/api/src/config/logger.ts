import pino, { type Logger } from 'pino';
import type { ApiEnv } from './env.js';

export function createLogger(env: Pick<ApiEnv, 'LOG_LEVEL' | 'LOG_PRETTY' | 'NODE_ENV'>): Logger {
  const usePretty = env.LOG_PRETTY && env.NODE_ENV !== 'test' && env.NODE_ENV !== 'production';

  return pino({
    name: 'tracepilot-api',
    level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'req.headers["x-api-key"]',
        'req.headers["x-tracepilot-key"]',
        'req.headers["x-internal-service-token"]',
        '*.password',
        '*.newPassword',
        '*.passwordHash',
        '*.password_hash',
        '*.accessToken',
        '*.refreshToken',
        '*.rawToken',
        '*.token',
        '*.tokenHash',
        '*.token_hash',
        '*.secret',
        '*.jwtSecret',
        '*.databaseUrl',
        '*.redisUrl',
        '*.pepper',
        'body.password',
        'body.newPassword',
        'body.token',
        'body.accessToken',
        'body.refreshToken',
        'metadata.password',
        'metadata.passwordHash',
        'metadata.accessToken',
        'metadata.refreshToken',
        'metadata.token',
        'metadata.tokenHash',
        'metadata.cookie',
        'metadata.authorization',
      ],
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
