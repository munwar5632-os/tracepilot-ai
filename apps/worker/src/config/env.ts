import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { envBooleanSchema, envPortSchema } from '@tracepilot/validation';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../../.env');

dotenv.config({ path: rootEnvPath });

const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: envBooleanSchema.default(false),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'DATABASE_URL must be a postgresql:// connection string',
    ),
  REDIS_URL: z
    .string()
    .min(1)
    .refine(
      (val) => val.startsWith('redis://') || val.startsWith('rediss://'),
      'REDIS_URL must be a redis:// or rediss:// connection string',
    ),
  BULLMQ_PREFIX: z.string().min(1).default('tracepilot'),
  SMOKE_QUEUE_NAME: z.string().min(1).default('tracepilot-smoke'),
  EMAIL_QUEUE_NAME: z.string().min(1).default('tracepilot-email'),
  WORKER_CONCURRENCY_SMOKE: z.coerce.number().int().min(1).max(20).default(2),
  WORKER_CONCURRENCY_EMAIL: z.coerce.number().int().min(1).max(10).default(2),
  WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  EMAIL_TRANSPORT: z.enum(['smtp']).default('smtp'),
  SMTP_HOST: z.string().min(1).default('127.0.0.1'),
  SMTP_PORT: envPortSchema.default(1025),
  SMTP_SECURE: envBooleanSchema.default(false),
  SMTP_FROM: z.string().min(3).default('TracePilot AI <noreply@tracepilot.local>'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  FRONTEND_URL: z.string().url().default('http://127.0.0.1:5174'),
  EMAIL_VERIFICATION_TTL_MINUTES: z.coerce.number().int().min(1).max(10080).default(1440),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  EMAIL_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
  EMAIL_RETRY_DELAY_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  EMAIL_OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(5000),
  MONITORING_ENABLED: envBooleanSchema.default(true),
  MONITORING_DISPATCH_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(5000),
  MONITORING_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
  MONITORING_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
  MONITORING_QUEUE_NAME: z.string().min(1).default('tracepilot-health-checks'),
  MONITORING_CONTROL_QUEUE_NAME: z.string().min(1).default('tracepilot-monitoring-control'),
  MONITORING_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  MONITORING_RETRY_DELAY_MS: z.coerce.number().int().min(200).max(30000).default(1000),
  MONITORING_LOCK_TTL_MS: z.coerce.number().int().min(5000).max(60000).default(15000),
  MONITORING_LOCK_PREFIX: z.string().min(1).default('tracepilot:monitoring'),
  MONITORING_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  MONITORING_CLEANUP_BATCH_SIZE: z.coerce.number().int().min(10).max(5000).default(500),
  MONITORING_RETENTION_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(60000)
    .max(86400000)
    .default(3600000),
  MONITORING_APPROVED_TARGETS: z.string().default(''),
  MONITORING_ALLOW_LOOPBACK_TARGETS: envBooleanSchema.default(false),
  MONITORING_MAX_RESPONSE_BYTES: z.coerce.number().int().min(512).max(65536).default(4096),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function parseWorkerEnv(raw: NodeJS.ProcessEnv): WorkerEnv {
  const parsed = workerEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid worker environment configuration: ${formatted}`);
  }
  return parsed.data;
}

let cachedEnv: WorkerEnv | null = null;

export function getEnv(): WorkerEnv {
  if (!cachedEnv) {
    cachedEnv = parseWorkerEnv(process.env);
  }
  return cachedEnv;
}
