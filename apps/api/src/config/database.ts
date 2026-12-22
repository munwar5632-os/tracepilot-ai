import pg from 'pg';
import type { DependencyCheck } from '@tracepilot/shared-types';
import { createPrismaClient, type PrismaClient } from '../lib/prisma.js';
import { withTimeout } from '../utils/timeout.js';
import type { ApiEnv } from './env.js';

const { Pool } = pg;

export interface DatabaseClient {
  pool: pg.Pool;
  prisma: PrismaClient;
  checkConnectivity: () => Promise<{ postgresql: DependencyCheck; pgvector: DependencyCheck }>;
  close: () => Promise<void>;
}

/**
 * Centralized PostgreSQL connection manager backed by a single pg.Pool shared
 * between Prisma ORM (via @prisma/adapter-pg) and raw readiness probes.
 * Never instantiate a client or pool per HTTP request.
 */
export function createDatabaseClient(
  env: Pick<
    ApiEnv,
    | 'NODE_ENV'
    | 'DATABASE_URL'
    | 'DATABASE_POOL_MAX'
    | 'DATABASE_POOL_IDLE_TIMEOUT_MS'
    | 'HEALTH_CHECK_TIMEOUT_MS'
  >,
): DatabaseClient {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: env.DATABASE_POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.HEALTH_CHECK_TIMEOUT_MS,
    statement_timeout: env.HEALTH_CHECK_TIMEOUT_MS,
  });

  const prisma = createPrismaClient(pool, env.NODE_ENV);

  async function checkConnectivity(): Promise<{
    postgresql: DependencyCheck;
    pgvector: DependencyCheck;
  }> {
    const pgStart = performance.now();
    try {
      await withTimeout(
        pool.query('SELECT 1 AS ok'),
        env.HEALTH_CHECK_TIMEOUT_MS,
        'PostgreSQL ping',
      );
      const pgLatency = Math.round(performance.now() - pgStart);

      const vecStart = performance.now();
      try {
        const extResult = await withTimeout(
          pool.query<{ extversion: string }>(
            "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
          ),
          env.HEALTH_CHECK_TIMEOUT_MS,
          'pgvector check',
        );
        const vecLatency = Math.round(performance.now() - vecStart);
        const row = extResult.rows[0];

        if (!row?.extversion) {
          return {
            postgresql: { status: 'up', required: true, latencyMs: pgLatency },
            pgvector: {
              status: 'down',
              required: true,
              latencyMs: vecLatency,
              message: 'pgvector extension is not installed',
            },
          };
        }

        return {
          postgresql: { status: 'up', required: true, latencyMs: pgLatency },
          pgvector: {
            status: 'up',
            required: true,
            latencyMs: vecLatency,
            version: row.extversion,
          },
        };
      } catch {
        return {
          postgresql: { status: 'up', required: true, latencyMs: pgLatency },
          pgvector: {
            status: 'down',
            required: true,
            latencyMs: Math.round(performance.now() - vecStart),
            message: 'Unable to verify pgvector extension',
          },
        };
      }
    } catch {
      const elapsed = Math.round(performance.now() - pgStart);
      return {
        postgresql: {
          status: 'down',
          required: true,
          latencyMs: elapsed,
          message: 'PostgreSQL unreachable',
        },
        pgvector: {
          status: 'unavailable',
          required: true,
          latencyMs: 0,
          message: 'Skipped because PostgreSQL is unavailable',
        },
      };
    }
  }

  async function close(): Promise<void> {
    await prisma.$disconnect();
    await pool.end();
  }

  return { pool, prisma, checkConnectivity, close };
}
