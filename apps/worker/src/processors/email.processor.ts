import type { Job } from 'bullmq';
import type { Logger } from 'pino';
import { emailJobPayloadSchema, type EmailJobPayload } from '@tracepilot/validation';
import type { EmailOutboxRepository } from '../repositories/email-outbox.repository.js';
import type { EmailTransport } from '../services/email.service.js';
import { buildAlertNotificationTemplate } from '../templates/alert-notification.js';
import { buildPasswordChangedTemplate } from '../templates/password-changed.js';
import { buildResetPasswordTemplate } from '../templates/reset-password.js';
import { buildVerifyEmailTemplate } from '../templates/verify-email.js';

export interface EmailProcessorDeps {
  outboxRepository: EmailOutboxRepository;
  emailTransport: EmailTransport;
  logger: Logger;
  frontendUrl: string;
  verificationTtlMinutes: number;
  resetTtlMinutes: number;
  maxAttempts: number;
}

export interface EmailJobResult {
  deliveryId: string;
  outcome: 'sent' | 'skipped';
  reason?: string;
}

function sanitizeSmtpError(err: unknown): string {
  if (!(err instanceof Error)) return 'SMTP send failed';
  // Keep only short operational message without credentials or tokens
  return `${err.name}: ${err.message}`.replace(/token=[^\s&]+/gi, 'token=[REDACTED]').slice(0, 400);
}

export function createEmailProcessor(deps: EmailProcessorDeps) {
  return async (job: Job<EmailJobPayload, EmailJobResult>): Promise<EmailJobResult> => {
    const payload = emailJobPayloadSchema.parse(job.data);
    const attemptNumber = job.attemptsMade + 1;
    const isFinalAttempt = attemptNumber >= (job.opts.attempts ?? deps.maxAttempts);

    const prepared = await deps.outboxRepository.prepareDelivery(payload.deliveryId, {
      verificationTtlMinutes: deps.verificationTtlMinutes,
      resetTtlMinutes: deps.resetTtlMinutes,
    });

    if (prepared.status === 'skip') {
      deps.logger.info(
        {
          jobId: job.id,
          deliveryId: payload.deliveryId,
          correlationId: payload.correlationId,
          reason: prepared.reason,
        },
        'Email delivery skipped idempotently',
      );
      return { deliveryId: payload.deliveryId, outcome: 'skipped', reason: prepared.reason };
    }

    let rendered;
    if (prepared.type === 'VERIFY_EMAIL') {
      if (!prepared.rawToken) {
        throw new Error('Missing verification token during preparation');
      }
      rendered = buildVerifyEmailTemplate({
        fullName: prepared.fullName,
        frontendUrl: deps.frontendUrl,
        rawToken: prepared.rawToken,
        ttlMinutes: prepared.ttlMinutes,
      });
    } else if (prepared.type === 'RESET_PASSWORD') {
      if (!prepared.rawToken) {
        throw new Error('Missing reset token during preparation');
      }
      rendered = buildResetPasswordTemplate({
        fullName: prepared.fullName,
        frontendUrl: deps.frontendUrl,
        rawToken: prepared.rawToken,
        ttlMinutes: prepared.ttlMinutes,
      });
    } else if (prepared.type === 'ALERT_NOTIFICATION') {
      if (!prepared.alert) {
        throw new Error('Missing alert metadata during preparation');
      }
      rendered = buildAlertNotificationTemplate({
        fullName: prepared.fullName,
        severity: prepared.alert.severity,
        title: prepared.alert.title,
        message: prepared.alert.message,
        frontendUrl: deps.frontendUrl,
        linkUrl: prepared.alert.linkUrl,
      });
    } else {
      rendered = buildPasswordChangedTemplate({
        fullName: prepared.fullName,
        changedAtIso: new Date().toISOString(),
      });
    }

    try {
      await deps.emailTransport.send({
        to: prepared.to,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });

      await deps.outboxRepository.markDeliverySent({
        deliveryId: prepared.deliveryId,
        userId: prepared.userId,
        type: prepared.type,
        correlationId: prepared.correlationId,
      });

      deps.logger.info(
        {
          jobId: job.id,
          deliveryId: prepared.deliveryId,
          type: prepared.type,
          correlationId: prepared.correlationId,
          attempt: attemptNumber,
        },
        'Email delivered via SMTP',
      );

      return { deliveryId: prepared.deliveryId, outcome: 'sent' };
    } catch (err) {
      const safeError = sanitizeSmtpError(err);
      await deps.outboxRepository.markDeliveryFailed({
        deliveryId: prepared.deliveryId,
        userId: prepared.userId,
        type: prepared.type,
        correlationId: prepared.correlationId,
        tokenHashToInvalidate: prepared.tokenHash,
        isFinalAttempt,
        errorMessage: safeError,
      });

      deps.logger.warn(
        {
          jobId: job.id,
          deliveryId: prepared.deliveryId,
          type: prepared.type,
          correlationId: prepared.correlationId,
          attempt: attemptNumber,
          isFinalAttempt,
          err: safeError,
        },
        'Email delivery attempt failed',
      );

      throw err;
    }
  };
}
