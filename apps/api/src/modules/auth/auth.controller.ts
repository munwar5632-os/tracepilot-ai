import type { NextFunction, Request, Response } from 'express';
import {
  clearRefreshTokenCookie,
  setNoStoreHeaders,
  setRefreshTokenCookie,
  type RefreshCookieConfig,
} from '../../lib/auth-cookies.js';
import { UnauthorizedError, ValidationError } from '../../lib/errors.js';
import type { EmailVerificationService } from '../email-verification/email-verification.service.js';
import type { PasswordResetService } from '../password-reset/password-reset.service.js';
import type { AuthService } from './auth.service.js';
import {
  normalizeEmail,
  sessionIdParamSchema,
  type ForgotPasswordRequestBody,
  type LoginRequestBody,
  type RegisterRequestBody,
  type ResendVerificationRequestBody,
  type ResetPasswordRequestBody,
  type VerifyEmailRequestBody,
} from './auth.validation.js';

function sanitizeHeaderValue(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function summarizeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const ua = userAgent.toLowerCase();
  if (ua.includes('postman')) return 'Postman Client';
  if (ua.includes('curl')) return 'CLI / curl';
  if (ua.includes('edg/')) return 'Edge Browser';
  if (ua.includes('chrome/')) return 'Chrome Browser';
  if (ua.includes('firefox/')) return 'Firefox Browser';
  if (ua.includes('safari/')) return 'Safari Browser';
  if (ua.includes('node') || ua.includes('undici')) return 'Node.js Client';
  return 'Web Client';
}

export function createAuthController(
  authService: AuthService,
  cookieConfig: RefreshCookieConfig,
  emailVerificationService?: EmailVerificationService,
  passwordResetService?: PasswordResetService,
) {
  function readRefreshCookie(req: Request): unknown {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    return cookies?.[cookieConfig.cookieName];
  }

  async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      const body = req.body as RegisterRequestBody;
      const result = await authService.register({
        fullName: body.fullName,
        email: body.email,
        emailNormalized: normalizeEmail(body.email),
        password: body.password,
        requestId: req.requestId,
      });
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  }

  async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      const body = req.body as LoginRequestBody;
      const userAgent = sanitizeHeaderValue(req.headers['user-agent'], 512);
      const ipAddress = sanitizeHeaderValue(req.ip || req.socket.remoteAddress, 45);
      const outcome = await authService.login({
        email: body.email,
        emailNormalized: normalizeEmail(body.email),
        password: body.password,
        deviceName: summarizeDevice(userAgent),
        ipAddress,
        userAgent,
        requestId: req.requestId,
      });

      setRefreshTokenCookie(res, outcome.refreshToken, outcome.refreshCookieMaxAgeMs, cookieConfig);
      res.status(200).json(outcome.body);
    } catch (err) {
      next(err);
    }
  }

  async function refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      const rawRefreshToken = readRefreshCookie(req);
      const outcome = await authService.refresh({
        rawRefreshToken,
        requestId: req.requestId,
      });

      setRefreshTokenCookie(res, outcome.refreshToken, outcome.refreshCookieMaxAgeMs, cookieConfig);
      res.status(200).json(outcome.body);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        clearRefreshTokenCookie(res, cookieConfig);
      }
      next(err);
    }
  }

  async function logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      const rawRefreshToken = readRefreshCookie(req);
      const body = await authService.logout({
        rawRefreshToken,
        requestId: req.requestId,
      });
      clearRefreshTokenCookie(res, cookieConfig);
      res.status(200).json(body);
    } catch (err) {
      clearRefreshTokenCookie(res, cookieConfig);
      next(err);
    }
  }

  async function logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!req.auth) {
        next(new UnauthorizedError());
        return;
      }
      const body = await authService.logoutAll({
        userId: req.auth.userId,
        requestId: req.requestId,
      });
      clearRefreshTokenCookie(res, cookieConfig);
      res.status(200).json(body);
    } catch (err) {
      next(err);
    }
  }

  async function me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!req.auth) {
        next(new UnauthorizedError());
        return;
      }
      const body = await authService.getCurrentUser({
        userId: req.auth.userId,
        requestId: req.requestId,
      });
      res.status(200).json(body);
    } catch (err) {
      next(err);
    }
  }

  async function listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!req.auth) {
        next(new UnauthorizedError());
        return;
      }
      const body = await authService.listSessions({
        userId: req.auth.userId,
        currentSessionId: req.auth.sessionId,
        requestId: req.requestId,
      });
      res.status(200).json(body);
    } catch (err) {
      next(err);
    }
  }

  async function revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!req.auth) {
        next(new UnauthorizedError());
        return;
      }
      const parsed = sessionIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        next(
          new ValidationError('Invalid session identifier.', [
            { field: 'sessionId', message: 'Session ID must be a valid UUID.' },
          ]),
        );
        return;
      }

      const result = await authService.revokeSession({
        userId: req.auth.userId,
        currentSessionId: req.auth.sessionId,
        targetSessionId: parsed.data.sessionId,
        requestId: req.requestId,
      });

      if (result.revokedCurrent) {
        clearRefreshTokenCookie(res, cookieConfig);
      }

      res.status(200).json(result.body);
    } catch (err) {
      next(err);
    }
  }

  async function verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!emailVerificationService) {
        next(new UnauthorizedError('Verification service not configured.'));
        return;
      }
      const body = req.body as VerifyEmailRequestBody;
      const result = await emailVerificationService.verifyEmail({
        token: body.token,
        requestId: req.requestId,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async function resendVerification(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!emailVerificationService) {
        next(new UnauthorizedError('Verification service not configured.'));
        return;
      }
      const body = req.body as ResendVerificationRequestBody;
      const result = await emailVerificationService.resendVerification({
        emailNormalized: normalizeEmail(body.email),
        requestId: req.requestId,
      });
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  }

  async function forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!passwordResetService) {
        next(new UnauthorizedError('Password reset service not configured.'));
        return;
      }
      const body = req.body as ForgotPasswordRequestBody;
      const result = await passwordResetService.forgotPassword({
        emailNormalized: normalizeEmail(body.email),
        requestId: req.requestId,
      });
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  }

  async function resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      setNoStoreHeaders(res);
      if (!passwordResetService) {
        next(new UnauthorizedError('Password reset service not configured.'));
        return;
      }
      const body = req.body as ResetPasswordRequestBody;
      const result = await passwordResetService.resetPassword({
        token: body.token,
        newPassword: body.newPassword,
        requestId: req.requestId,
      });
      clearRefreshTokenCookie(res, cookieConfig);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  return {
    register,
    login,
    refresh,
    logout,
    logoutAll,
    me,
    listSessions,
    revokeSession,
    verifyEmail,
    resendVerification,
    forgotPassword,
    resetPassword,
  };
}
