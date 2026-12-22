import { PrismaPg } from '@prisma/adapter-pg';
import type pg from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Instantiates a Prisma 7 Client bound to an existing pg.Pool via @prisma/adapter-pg.
 * Sharing the pool avoids duplicate connection pools between Prisma ORM and raw
 * readiness probes (SELECT 1 / pgvector extension checks).
 *
 * Query parameter logging is intentionally disabled so secrets, password hashes,
 * and token hashes are never emitted to logs.
 */
export function createPrismaClient(pool: pg.Pool, nodeEnv: string): PrismaClient {
  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export { PrismaClient };
