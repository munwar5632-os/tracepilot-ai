import type { WorkspaceAccessContext } from '../authorization/authorization.types.js';

export interface AuthenticatedUserContext {
  userId: string;
  sessionId: string;
  tokenJti: string;
  emailVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: AuthenticatedUserContext;
      workspaceAccess?: WorkspaceAccessContext;
    }
  }
}
