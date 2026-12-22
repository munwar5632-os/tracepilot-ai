import type { User } from '../../generated/prisma/client.js';
import type { CurrentUserDto, PublicUserDto } from './auth.types.js';

/**
 * Explicitly selects public-safe user fields. Never spreads Prisma models so
 * passwordHash and internal status metadata cannot accidentally leak.
 */
export function mapUserToPublicDto(
  user: Pick<User, 'id' | 'fullName' | 'email' | 'emailVerifiedAt'>,
): PublicUserDto {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    emailVerified: user.emailVerifiedAt !== null,
  };
}

export function mapUserToCurrentDto(
  user: Pick<User, 'id' | 'fullName' | 'email' | 'emailVerifiedAt' | 'status' | 'createdAt'>,
): CurrentUserDto {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    emailVerified: user.emailVerifiedAt !== null,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
  };
}
