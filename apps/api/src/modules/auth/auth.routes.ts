import { Router, type RequestHandler } from 'express';
import type { RefreshCookieConfig } from '../../lib/auth-cookies.js';
import { validateBody } from '../../middleware/validate-request.js';
import type { EmailVerificationService } from '../email-verification/email-verification.service.js';
import type { PasswordResetService } from '../password-reset/password-reset.service.js';
import { createAuthController } from './auth.controller.js';
import type { AuthService } from './auth.service.js';
import {
  forgotPasswordRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  verifyEmailRequestSchema,
} from './auth.validation.js';

export interface CreateAuthRouterOptions {
  authService: AuthService;
  cookieConfig: RefreshCookieConfig;
  registerRateLimiter: RequestHandler;
  loginRateLimiter: RequestHandler;
  refreshRateLimiter: RequestHandler;
  sessionRateLimiter: RequestHandler;
  csrfProtection: RequestHandler;
  authenticate: RequestHandler;
  emailVerificationService?: EmailVerificationService;
  passwordResetService?: PasswordResetService;
  tokenRateLimiter?: RequestHandler;
  resendRateLimiter?: RequestHandler;
  forgotRateLimiter?: RequestHandler;
}

const noop: RequestHandler = (_req, _res, next) => next();

export function createAuthRouter(options: CreateAuthRouterOptions): Router {
  const router = Router();
  const controller = createAuthController(
    options.authService,
    options.cookieConfig,
    options.emailVerificationService,
    options.passwordResetService,
  );

  router.post(
    '/register',
    options.registerRateLimiter,
    validateBody(registerRequestSchema),
    controller.register,
  );

  router.post(
    '/login',
    options.csrfProtection,
    options.loginRateLimiter,
    validateBody(loginRequestSchema),
    controller.login,
  );

  router.post('/refresh', options.csrfProtection, options.refreshRateLimiter, controller.refresh);

  router.post('/logout', options.csrfProtection, options.refreshRateLimiter, controller.logout);

  router.post(
    '/logout-all',
    options.csrfProtection,
    options.sessionRateLimiter,
    options.authenticate,
    controller.logoutAll,
  );

  router.get('/me', options.sessionRateLimiter, options.authenticate, controller.me);

  router.get(
    '/sessions',
    options.sessionRateLimiter,
    options.authenticate,
    controller.listSessions,
  );

  router.delete(
    '/sessions/:sessionId',
    options.csrfProtection,
    options.sessionRateLimiter,
    options.authenticate,
    controller.revokeSession,
  );

  // Phase 2D: Email verification & password recovery (POST-only so link scanners cannot consume tokens)
  router.post(
    '/verify-email',
    options.tokenRateLimiter ?? noop,
    validateBody(verifyEmailRequestSchema),
    controller.verifyEmail,
  );

  router.post(
    '/resend-verification',
    options.resendRateLimiter ?? noop,
    validateBody(resendVerificationRequestSchema),
    controller.resendVerification,
  );

  router.post(
    '/forgot-password',
    options.forgotRateLimiter ?? noop,
    validateBody(forgotPasswordRequestSchema),
    controller.forgotPassword,
  );

  router.post(
    '/reset-password',
    options.tokenRateLimiter ?? noop,
    validateBody(resetPasswordRequestSchema),
    controller.resetPassword,
  );

  return router;
}
