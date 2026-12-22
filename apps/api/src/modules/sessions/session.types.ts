export interface SessionSummaryDto {
  id: string;
  deviceName: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export type RefreshRotationResult =
  | {
      outcome: 'rotated';
      user: {
        id: string;
        fullName: string;
        email: string;
        emailVerifiedAt: Date | null;
      };
      sessionId: string;
      familyId: string;
      sessionExpiresAt: Date;
      newRefreshTokenExpiresAt: Date;
    }
  | {
      outcome: 'reused';
      userId: string;
      sessionId: string;
      familyId: string;
    }
  | {
      outcome: 'invalid';
    };
