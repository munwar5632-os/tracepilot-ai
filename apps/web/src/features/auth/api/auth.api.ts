import type {
  AuthUser,
  LoginResponseData,
  SessionInfo,
  WorkspaceSummary,
} from '@/features/auth/types/auth.types';
import { apiRequest } from '@/lib/api/client';

interface ApiSuccess<T> {
  success: true;
  message?: string;
  data: T;
  requestId?: string;
}

export const authApi = {
  register(payload: { fullName: string; email: string; password: string }) {
    return apiRequest<{ success: true; message: string; requestId?: string }>(
      '/api/v1/auth/register',
      {
        method: 'POST',
        body: payload,
      },
    );
  },

  login(payload: { email: string; password: string }) {
    return apiRequest<ApiSuccess<LoginResponseData>>('/api/v1/auth/login', {
      method: 'POST',
      body: payload,
      withCredentials: true,
      csrf: true,
    });
  },

  logout() {
    return apiRequest<{ success: true; message: string }>('/api/v1/auth/logout', {
      method: 'POST',
      withCredentials: true,
      csrf: true,
    });
  },

  logoutAll() {
    return apiRequest<{ success: true; message: string }>('/api/v1/auth/logout-all', {
      method: 'POST',
      auth: true,
      withCredentials: true,
      csrf: true,
    });
  },

  getMe() {
    return apiRequest<ApiSuccess<{ user: AuthUser }>>('/api/v1/auth/me', {
      method: 'GET',
      auth: true,
    });
  },

  listSessions() {
    return apiRequest<ApiSuccess<{ sessions: SessionInfo[] }>>('/api/v1/auth/sessions', {
      method: 'GET',
      auth: true,
    });
  },

  revokeSession(sessionId: string) {
    return apiRequest<{ success: true; message: string }>(
      `/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
        auth: true,
        withCredentials: true,
        csrf: true,
      },
    );
  },

  verifyEmail(token: string) {
    return apiRequest<{ success: true; message: string }>('/api/v1/auth/verify-email', {
      method: 'POST',
      body: { token },
    });
  },

  resendVerification(email: string) {
    return apiRequest<{ success: true; message: string }>('/api/v1/auth/resend-verification', {
      method: 'POST',
      body: { email },
    });
  },

  forgotPassword(email: string) {
    return apiRequest<{ success: true; message: string }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  },

  resetPassword(payload: { token: string; newPassword: string }) {
    return apiRequest<{ success: true; message: string }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: payload,
      withCredentials: true,
    });
  },

  listWorkspaces() {
    return apiRequest<ApiSuccess<WorkspaceSummary[]>>('/api/v1/workspaces?limit=20', {
      method: 'GET',
      auth: true,
    });
  },
};
