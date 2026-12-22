import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const listWorkspaceAuditLogsQuerySchema = paginationQuerySchema
  .omit({ search: true })
  .extend({
    action: z.string().trim().min(1).max(120).optional(),
    actorUserId: z.string().uuid('actorUserId must be a valid UUID.').optional(),
    resourceType: z.string().trim().min(1).max(80).optional(),
    resourceId: z.string().trim().min(1).max(128).optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    (data) => {
      if (data.from && data.to) {
        return new Date(data.from) <= new Date(data.to);
      }
      return true;
    },
    { message: 'from must be earlier than or equal to to.', path: ['from'] },
  );

export type ListWorkspaceAuditLogsQuery = z.infer<typeof listWorkspaceAuditLogsQuerySchema>;
