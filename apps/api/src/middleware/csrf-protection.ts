import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../lib/errors.js';

export interface CsrfProtectionConfig {
  allowedOrigins: string[];
  headerName: string;
  requiredHeaderValue?: string;
}

/**
 * Defense-in-depth CSRF protection for cookie-dependent state-changing auth routes.
 * Enforces:
 * 1. If an Origin header is present, it must exactly match an approved origin.
 * 2. An explicit custom request header (e.g. `X-TracePilot-CSRF: 1`) must be present,
 *    preventing simple cross-site HTML form POSTs and requiring CORS preflight.
 * Never relies on SameSite cookies alone.
 */
export function createCsrfProtection(config: CsrfProtectionConfig) {
  const normalizedHeaderName = config.headerName.toLowerCase();
  const allowedOriginSet = new Set(config.allowedOrigins);
  const expectedValue = config.requiredHeaderValue ?? '1';

  return (req: Request, _res: Response, next: NextFunction): void => {
    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader.length > 0) {
      if (!allowedOriginSet.has(originHeader)) {
        next(new ForbiddenError('Origin is not permitted for this request.'));
        return;
      }
    }

    const csrfHeader = req.headers[normalizedHeaderName];
    if (typeof csrfHeader !== 'string' || csrfHeader.trim() !== expectedValue) {
      next(new ForbiddenError('Missing or invalid CSRF protection header.'));
      return;
    }

    next();
  };
}
