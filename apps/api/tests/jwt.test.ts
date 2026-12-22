import crypto from 'node:crypto';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { createJwtService } from '../src/lib/jwt.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  isValidRefreshTokenFormat,
} from '../src/lib/refresh-token.js';

const SECRET = 'unit-test-jwt-secret-key-minimum-32-bytes-long!';
const ISSUER = 'tracepilot-api-test';
const AUDIENCE = 'tracepilot-web-test';

describe('JWT access tokens and opaque refresh tokens', () => {
  const jwtService = createJwtService({
    secret: SECRET,
    issuer: ISSUER,
    audience: AUDIENCE,
    ttlSeconds: 900,
  });
  const userId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const secretKey = new TextEncoder().encode(SECRET);

  it('signs and verifies a valid HS256 access token with required claims', async () => {
    const signed = await jwtService.signAccessToken({ userId, sessionId });
    expect(signed.expiresIn).toBe(900);

    const claims = await jwtService.verifyAccessToken(signed.token);
    expect(claims.sub).toBe(userId);
    expect(claims.sid).toBe(sessionId);
    expect(claims.jti).toBe(signed.jti);
    expect(claims.iss).toBe(ISSUER);
    expect(claims.aud).toBe(AUDIENCE);
    expect(claims.tokenUse).toBe('access');
  });

  it('rejects expired, malformed, invalid signature, wrong issuer/audience, wrong purpose, missing claims, and wrong alg', async () => {
    // Malformed
    await expect(jwtService.verifyAccessToken('not-a-jwt')).rejects.toThrow();

    // Expired
    const expired = await new SignJWT({ sid: sessionId, tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(secretKey);
    await expect(jwtService.verifyAccessToken(expired)).rejects.toThrow();

    // Wrong signature
    const wrongSig = await new SignJWT({ sid: sessionId, tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(new TextEncoder().encode('completely-different-secret-key-at-least-32-chars'));
    await expect(jwtService.verifyAccessToken(wrongSig)).rejects.toThrow();

    // Wrong issuer
    const wrongIss = await new SignJWT({ sid: sessionId, tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer('other-issuer')
      .setAudience(AUDIENCE)
      .sign(secretKey);
    await expect(jwtService.verifyAccessToken(wrongIss)).rejects.toThrow();

    // Wrong audience
    const wrongAud = await new SignJWT({ sid: sessionId, tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer(ISSUER)
      .setAudience('other-audience')
      .sign(secretKey);
    await expect(jwtService.verifyAccessToken(wrongAud)).rejects.toThrow();

    // Wrong tokenUse
    const wrongPurpose = await new SignJWT({ sid: sessionId, tokenUse: 'refresh' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(secretKey);
    await expect(jwtService.verifyAccessToken(wrongPurpose)).rejects.toThrow();

    // Missing sid
    const missingSid = await new SignJWT({ tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(secretKey);
    await expect(jwtService.verifyAccessToken(missingSid)).rejects.toThrow();

    // Unsupported algorithm (HS512)
    const wrongAlg = await new SignJWT({ sid: sessionId, tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS512' })
      .setSubject(userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(secretKey);
    await expect(jwtService.verifyAccessToken(wrongAlg)).rejects.toThrow();
  });

  it('generates opaque base64url refresh tokens and SHA-256 digests', () => {
    const t1 = generateRefreshToken();
    const t2 = generateRefreshToken();
    expect(t1.rawToken).not.toBe(t2.rawToken);
    expect(isValidRefreshTokenFormat(t1.rawToken)).toBe(true);
    expect(isValidRefreshTokenFormat('short')).toBe(false);
    expect(t1.tokenHash).toBe(hashRefreshToken(t1.rawToken));
    expect(t1.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
