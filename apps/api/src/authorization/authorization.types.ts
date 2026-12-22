import type { WorkspaceRole } from '../generated/prisma/enums.js';

export interface WorkspaceAccessContext {
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  membershipId: string;
  role: WorkspaceRole;
}
