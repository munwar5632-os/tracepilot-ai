/**
 * Validates post-auth redirect destinations to prevent open-redirect attacks.
 * Permits strictly relative internal paths starting with a single `/`.
 */
export function getSafeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;
  // Disallow bouncing straight back to auth-only entry screens.
  if (trimmed === '/login' || trimmed === '/register') return fallback;
  return trimmed;
}
