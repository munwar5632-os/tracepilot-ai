import { z } from 'zod';
import type {
  DependencyCheck,
  LivenessResponse,
  ReadinessResponse,
} from '@tracepilot/shared-types';

export interface HealthCheckProviders {
  checkDatabase: () => Promise<{ postgresql: DependencyCheck; pgvector: DependencyCheck }>;
  checkRedis: () => Promise<DependencyCheck>;
  checkAiService: () => Promise<DependencyCheck>;
}

export interface HealthService {
  getLiveness: () => LivenessResponse;
  getReadiness: () => Promise<{ httpStatus: 200 | 503; body: ReadinessResponse }>;
}

const SERVICE_NAME = 'tracepilot-api';

export function createAiServiceChecker(config: {
  enabled: boolean;
  baseUrl: string;
  timeoutMs: number;
}): () => Promise<DependencyCheck> {
  return async (): Promise<DependencyCheck> => {
    if (!config.enabled) {
      return {
        status: 'disabled',
        required: false,
        latencyMs: 0,
        message: 'AI service integration disabled',
      };
    }

    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);

    try {
      const url = new URL('/readyz', config.baseUrl);
      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
      });
      const latencyMs = Math.round(performance.now() - start);

      if (response.ok) {
        const details = z
          .object({
            dependencies: z.object({
              ollama: z.object({
                model: z.string().max(80).nullable(),
                state: z.enum([
                  'ai_disabled',
                  'ollama_unavailable',
                  'model_missing',
                  'model_ready',
                ]),
              }),
            }),
          })
          .safeParse(await response.json().catch(() => null));
        const ollama = details.success ? details.data.dependencies.ollama : undefined;
        return {
          status: 'up',
          required: false,
          latencyMs,
          ...(ollama ? { model: ollama.model ?? undefined, modelState: ollama.state } : {}),
        };
      }

      return {
        status: 'unavailable',
        required: false,
        latencyMs,
        message: `FastAPI returned HTTP ${response.status}`,
      };
    } catch {
      return {
        status: 'unavailable',
        required: false,
        latencyMs: Math.round(performance.now() - start),
        message: 'FastAPI unreachable',
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createHealthService(
  environment: string,
  providers: HealthCheckProviders,
  startedAtMs = Date.now(),
): HealthService {
  function getUptimeSeconds(): number {
    return Math.max(0, Math.round(((Date.now() - startedAtMs) / 1000) * 100) / 100);
  }

  function getLiveness(): LivenessResponse {
    return {
      service: SERVICE_NAME,
      status: 'ok',
      environment,
      timestamp: new Date().toISOString(),
      uptimeSeconds: getUptimeSeconds(),
    };
  }

  async function getReadiness(): Promise<{ httpStatus: 200 | 503; body: ReadinessResponse }> {
    const [dbResult, redis, aiService] = await Promise.all([
      providers.checkDatabase(),
      providers.checkRedis(),
      providers.checkAiService(),
    ]);

    const coreHealthy =
      dbResult.postgresql.status === 'up' &&
      dbResult.pgvector.status === 'up' &&
      redis.status === 'up';

    const status = coreHealthy ? 'ok' : 'unavailable';

    return {
      httpStatus: coreHealthy ? 200 : 503,
      body: {
        service: SERVICE_NAME,
        status,
        environment,
        timestamp: new Date().toISOString(),
        uptimeSeconds: getUptimeSeconds(),
        dependencies: {
          postgresql: dbResult.postgresql,
          pgvector: dbResult.pgvector,
          redis,
          aiService,
        },
      },
    };
  }

  return { getLiveness, getReadiness };
}
