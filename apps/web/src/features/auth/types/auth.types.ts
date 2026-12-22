export type AuthStatus =
  | 'initializing'
  | 'authenticated'
  | 'unauthenticated'
  | 'verification-required'
  | 'temporarily-unavailable';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  emailVerified: boolean;
  status?: string;
  createdAt?: string;
}

export interface LoginResponseData {
  user: AuthUser;
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  authenticatedSession: boolean;
}

export interface RefreshResponseData {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user?: AuthUser;
}

export interface SessionInfo {
  id: string;
  deviceName: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: 'ADMIN' | 'DEVELOPER' | 'VIEWER';
  projectCount: number;
}
