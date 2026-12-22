import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, RateLimitError } from '../lib/errors.js';

interface ErrorBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ field?: string; message: string }>;
    requestId: string;
  };
  requestId: string;
}

function isMalformedJsonError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const record = err as { type?: unknown; status?: unknown; body?: unknown };
  return (
    record.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && record.status === 400 && 'body' in record)
  );
}

function isPayloadTooLargeError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: unknown }).type === 'entity.too.large'
  );
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof RateLimitError) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }

    if (err instanceof AppError) {
      const body: ErrorBody = {
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
          requestId: req.requestId,
        },
        requestId: req.requestId,
      };
      res.status(err.statusCode).json(body);
      return;
    }

    if (isMalformedJsonError(err)) {
      const body: ErrorBody = {
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Request body contains malformed JSON.',
          requestId: req.requestId,
        },
        requestId: req.requestId,
      };
      res.status(400).json(body);
      return;
    }

    if (isPayloadTooLargeError(err)) {
      const body: ErrorBody = {
        success: false,
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds configured limit.',
          requestId: req.requestId,
        },
        requestId: req.requestId,
      };
      res.status(413).json(body);
      return;
    }

    logger.error(
      {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        errName: err instanceof Error ? err.name : 'UnknownError',
      },
      'Unhandled request error',
    );

    const body: ErrorBody = {
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
        requestId: req.requestId,
      },
      requestId: req.requestId,
    };
    res.status(500).json(body);
  };
}
