import crypto from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

export const ACCESS_TOKEN_ALGORITHM = 'HS256' as const;
export const ACCESS_TOKEN_USE = 'access' as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JwtConfig {
  secret: string;
  issuer: string;
  audience: string;
  ttlSeconds: number;
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  jti: string;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
  tokenUse: 'access';
}

export interface SignedAccessToken {
  token: string;
  expiresIn: number;
  jti: string;
}

export function createJwtService(config: JwtConfig) {
  if (!config.secret || config.secret.length < 32) {
    throw new Error('JWT signing secret must be at least 32 characters');
  }
  const secretKey = new TextEncoder().encode(config.secret);

  async function signAccessToken(input: {
    userId: string;
    sessionId: string;
  }): Promise<SignedAccessToken> {
    if (!UUID_REGEX.test(input.userId) || !UUID_REGEX.test(input.sessionId)) {
      throw new Error('userId and sessionId must be valid UUIDs');
    }

    const jti = crypto.randomUUID();
    const token = await new SignJWT({
      sid: input.sessionId,
      tokenUse: ACCESS_TOKEN_USE,
    })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALGORITHM, typ: 'JWT' })
      .setSubject(input.userId)
      .setJti(jti)
      .setIssuedAt()
      .setIssuer(config.issuer)
      .setAudience(config.audience)
      .setExpirationTime(`${config.ttlSeconds}s`)
      .sign(secretKey);

    return {
      token,
      expiresIn: config.ttlSeconds,
      jti,
    };
  }

  async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: [ACCESS_TOKEN_ALGORITHM],
      issuer: config.issuer,
      audience: config.audience,
      requiredClaims: ['sub', 'iat', 'exp', 'jti', 'iss', 'aud'],
    });

    const sub = payload.sub;
    const sid = payload.sid;
    const jti = payload.jti;
    const tokenUse = payload.tokenUse;
    const aud = Array.isArray(payload.aud) ? payload.aud[0] : payload.aud;

    if (
      typeof sub !== 'string' ||
      !UUID_REGEX.test(sub) ||
      typeof sid !== 'string' ||
      !UUID_REGEX.test(sid) ||
      typeof jti !== 'string' ||
      jti.length === 0 ||
      tokenUse !== ACCESS_TOKEN_USE ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number' ||
      typeof payload.iss !== 'string' ||
      typeof aud !== 'string'
    ) {
      throw new Error('Invalid access token claims');
    }

    return {
      sub,
      sid,
      jti,
      iat: payload.iat,
      exp: payload.exp,
      iss: payload.iss,
      aud,
      tokenUse: ACCESS_TOKEN_USE,
    };
  }

  return { signAccessToken, verifyAccessToken };
}

export type JwtService = ReturnType<typeof createJwtService>;
