import type { AccountStatus } from '../../generated/prisma/enums.js';
import type { SessionSummaryDto } from '../sessions/session.types.js';

export interface PublicUserDto {
  id: string;
  fullName: string;
  email: string;
  emailVerified: boolean;
}

export interface CurrentUserDto extends PublicUserDto {
  status: AccountStatus;
  createdAt: string;
}

export interface RegisterResponseDto {
  success: true;
  message: string;
  requestId: string;
}

export interface LoginResponseDto {
  success: true;
  message: string;
  data: {
    user: PublicUserDto;
    accessToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
    authenticatedSession: true;
  };
  requestId: string;
}

export interface RefreshResponseDto {
  success: true;
  message: string;
  data: {
    user: PublicUserDto;
    accessToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
    authenticatedSession: true;
  };
  requestId: string;
}

export interface CurrentUserResponseDto {
  success: true;
  data: {
    user: CurrentUserDto;
  };
  requestId: string;
}

export interface SessionsListResponseDto {
  success: true;
  data: {
    sessions: SessionSummaryDto[];
  };
  requestId: string;
}

export interface GenericAuthSuccessDto {
  success: true;
  message: string;
  requestId: string;
}

export interface RegisterCommand {
  fullName: string;
  email: string;
  emailNormalized: string;
  password: string;
  requestId: string;
}

export interface LoginCommand {
  email: string;
  emailNormalized: string;
  password: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string;
}
