import type { CookieOptions, Response } from 'express';

export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface RefreshCookieConfig {
  cookieName: string;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
}

function baseCookieOptions(config: RefreshCookieConfig): CookieOptions {
  // Omit Domain intentionally so the cookie stays host-only for the issuing API host.
  return {
    httpOnly: true,
    secure: config.secure,
    sameSite: config.sameSite,
    path: REFRESH_COOKIE_PATH,
  };
}

export function setRefreshTokenCookie(
  res: Response,
  rawToken: string,
  maxAgeMs: number,
  config: RefreshCookieConfig,
): void {
  res.cookie(config.cookieName, rawToken, {
    ...baseCookieOptions(config),
    maxAge: Math.max(0, Math.floor(maxAgeMs)),
  });
}

export function clearRefreshTokenCookie(res: Response, config: RefreshCookieConfig): void {
  res.clearCookie(config.cookieName, baseCookieOptions(config));
}

export function setNoStoreHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}
