import type { Session } from '../../generated/prisma/client.js';
import type { SessionSummaryDto } from './session.types.js';

/**
 * Maps a database session to a safe public summary (omits IP address and user-agent).
 */
export function mapSessionToSummaryDto(
  session: Pick<Session, 'id' | 'deviceName' | 'createdAt' | 'lastActivityAt' | 'expiresAt'>,
  currentSessionId: string,
): SessionSummaryDto {
  return {
    id: session.id,
    deviceName: session.deviceName,
    createdAt: session.createdAt.toISOString(),
    lastActivityAt: session.lastActivityAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    isCurrent: session.id === currentSessionId,
  };
}
