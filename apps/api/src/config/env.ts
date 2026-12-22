import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { envBooleanSchema, envPortSchema } from '@tracepilot/validation';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../../.env');

dotenv.config({ path: rootEnvPath });

const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: envPortSchema.default(4100),
  CORS_ORIGINS: z.string().default('http://localhost:5174,http://127.0.0.1:5174'),
  REQUEST_BODY_LIMIT: z.string().min(1).default('2mb'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: envBooleanSchema.default(false),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'DATABASE_URL must be a postgresql:// connection string',
    ),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DATABASE_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  REDIS_URL: z
    .string()
    .min(1)
    .refine(
      (val) => val.startsWith('redis://') || val.startsWith('rediss://'),
      'REDIS_URL must be a redis:// or rediss:// connection string',
    ),
  HEALTH_CHECK_TIMEOUT_MS: z.coerce.number().int().min(200).max(15000).default(3000),
  AI_SERVICE_ENABLED: envBooleanSchema.default(true),
  AI_SERVICE_URL: z.string().url().default('http://127.0.0.1:8100'),
  AI_SERVICE_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(200).max(15000).default(3000),
  KNOWLEDGE_TIMEOUT_MS: z.coerce.number().int().min(10000).max(600000).default(240000),
  KNOWLEDGE_CONCURRENCY: z.coerce.number().int().min(1).max(2).default(1),
  KNOWLEDGE_CANDIDATES: z.coerce.number().int().min(5).max(100).default(20),
  KNOWLEDGE_RRF_CONSTANT: z.coerce.number().int().min(1).max(200).default(60),
  KNOWLEDGE_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.35),
  AI_REQUEST_TIMEOUT_SECONDS: z.coerce.number().min(2).max(600).default(240),
  AI_INTERNAL_API_KEY: z.string().trim().default(''),
  AI_INVESTIGATION_QUEUE_NAME: z.string().min(1).default('tracepilot-ai-investigations'),
  AI_MAX_CONCURRENT_REQUESTS: z.coerce.number().int().min(1).max(4).default(1),
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(19456).max(262144).default(19456),
  ARGON2_TIME_COST: z.coerce.number().int().min(2).max(10).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(8).default(1),
  AUTH_RATE_LIMIT_PREFIX: z.string().min(1).default('tracepilot:ratelimit:auth'),
  AUTH_RATE_LIMIT_KEY_PEPPER: z.string().min(16).optional(),
  AUTH_REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(5),
  AUTH_REGISTER_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  AUTH_LOGIN_IP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(20),
  AUTH_LOGIN_IP_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(5),
  AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  JWT_ACCESS_SECRET: z
    .string({ required_error: 'JWT_ACCESS_SECRET is required' })
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters')
    .refine(
      (val) => !val.toLowerCase().startsWith('replace-with-'),
      'JWT_ACCESS_SECRET must not use a placeholder value',
    ),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_ISSUER: z.string().min(1).default('tracepilot-api'),
  JWT_AUDIENCE: z.string().min(1).default('tracepilot-web'),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(2592000).default(604800),
  SESSION_ABSOLUTE_TTL_SECONDS: z.coerce.number().int().min(60).max(2592000).default(604800),
  REFRESH_COOKIE_NAME: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'REFRESH_COOKIE_NAME contains invalid characters')
    .default('tp_refresh'),
  COOKIE_SECURE: envBooleanSchema.default(false),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CSRF_HEADER_NAME: z
    .string()
    .min(1)
    .transform((v) => v.trim().toLowerCase())
    .default('x-tracepilot-csrf'),
  AUTH_REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(30),
  AUTH_REFRESH_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  AUTH_SESSION_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(60),
  AUTH_SESSION_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  EMAIL_QUEUE_NAME: z.string().min(1).default('tracepilot-email'),
  EMAIL_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
  EMAIL_RETRY_DELAY_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  EMAIL_VERIFICATION_TTL_MINUTES: z.coerce.number().int().min(1).max(10080).default(1440),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  AUTH_EMAIL_RESEND_IP_MAX: z.coerce.number().int().min(1).max(1000).default(10),
  AUTH_EMAIL_RESEND_ACCOUNT_MAX: z.coerce.number().int().min(1).max(100).default(3),
  AUTH_EMAIL_RESEND_COOLDOWN_SEC: z.coerce.number().int().min(0).max(3600).default(60),
  AUTH_EMAIL_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  AUTH_FORGOT_IP_MAX: z.coerce.number().int().min(1).max(1000).default(10),
  AUTH_FORGOT_ACCOUNT_MAX: z.coerce.number().int().min(1).max(100).default(3),
  AUTH_FORGOT_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  AUTH_TOKEN_IP_MAX: z.coerce.number().int().min(1).max(1000).default(20),
  AUTH_TOKEN_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(86400).default(900),
  WORKSPACE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(2000).default(120),
  WORKSPACE_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(3600).default(60),
  MONITORING_APPROVED_TARGETS: z.string().default(''),
  MONITORING_ALLOW_LOOPBACK_TARGETS: envBooleanSchema.default(false),
  MONITORING_CHECK_COOLDOWN_SEC: z.coerce.number().int().min(1).max(300).default(5),
  MONITORING_MANUAL_CHECK_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(30),
  MONITORING_MANUAL_CHECK_RATE_LIMIT_WINDOW_SEC: z.coerce
    .number()
    .int()
    .min(1)
    .max(3600)
    .default(60),
  MONITORING_MAX_RESPONSE_BYTES: z.coerce.number().int().min(512).max(65536).default(4096),
  LOG_INGEST_MAX_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(50),
  LOG_INGEST_BODY_LIMIT: z.string().min(2).max(20).default('256kb'),
  LOG_INGEST_CRED_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(300),
  LOG_INGEST_IP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(20000).default(600),
  LOG_INGEST_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().min(1).max(3600).default(60),
  LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  LOG_CLEANUP_BATCH_SIZE: z.coerce.number().int().min(1).max(5000).default(500),
});

export type ApiEnv = z.infer<typeof apiEnvSchema> & {
  corsOriginsList: string[];
  monitoringApprovedTargetsList: string[];
};

export function parseApiEnv(raw: NodeJS.ProcessEnv): ApiEnv {
  const parsed = apiEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API environment configuration: ${formatted}`);
  }

  const data = parsed.data;

  if (data.NODE_ENV === 'production' && !data.COOKIE_SECURE) {
    throw new Error(
      'Invalid API environment configuration: COOKIE_SECURE must be true in production',
    );
  }
  if (data.COOKIE_SAME_SITE === 'none' && !data.COOKIE_SECURE) {
    throw new Error(
      'Invalid API environment configuration: COOKIE_SECURE must be true when COOKIE_SAME_SITE=none',
    );
  }
  if (
    data.AUTH_RATE_LIMIT_KEY_PEPPER &&
    data.JWT_ACCESS_SECRET === data.AUTH_RATE_LIMIT_KEY_PEPPER
  ) {
    throw new Error(
      'Invalid API environment configuration: JWT_ACCESS_SECRET must not reuse AUTH_RATE_LIMIT_KEY_PEPPER',
    );
  }
  if (data.JWT_ACCESS_SECRET === data.DATABASE_URL) {
    throw new Error(
      'Invalid API environment configuration: JWT_ACCESS_SECRET must not reuse DATABASE_URL',
    );
  }

  const corsOriginsList = data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  const monitoringApprovedTargetsList = data.MONITORING_APPROVED_TARGETS.split(',')
    .map((target) => target.trim())
    .filter((target) => target.length > 0);

  return {
    ...data,
    corsOriginsList,
    monitoringApprovedTargetsList,
  };
}

let cachedEnv: ApiEnv | null = null;

export function getEnv(): ApiEnv {
  if (!cachedEnv) {
    cachedEnv = parseApiEnv(process.env);
  }
  return cachedEnv;
}
