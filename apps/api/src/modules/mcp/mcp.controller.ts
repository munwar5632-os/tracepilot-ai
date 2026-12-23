import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import type { McpService } from './mcp.service.js';
import {
  mcpGetMetricsSchema,
  mcpHealthHistorySchema,
  mcpIncidentDetailsSchema,
  mcpListInvestigationsSchema,
  mcpListServicesSchema,
  mcpScopeHeadersSchema,
  mcpSearchKnowledgeSchema,
  mcpSearchLogsSchema,
  type McpScopeHeaders,
} from './mcp.validation.js';

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getRequestId(req: Request): string | undefined {
  const header = req.headers['x-request-id'];
  if (typeof header === 'string' && header.trim()) return header.trim().slice(0, 128);
  return undefined;
}

function parseScope(req: Request): McpScopeHeaders {
  const parsed = mcpScopeHeadersSchema.safeParse({
    workspaceId: req.headers['x-workspace-id'],
    projectId: req.headers['x-project-id'],
    environmentId: req.headers['x-environment-id'],
  });
  if (!parsed.success) {
    throw new ValidationError(
      'Valid X-Workspace-Id, X-Project-Id, and X-Environment-Id headers are required',
    );
  }
  return parsed.data;
}

export function createMcpAuthMiddleware(internalApiKey: string) {
  const expected = internalApiKey.trim();
  return (req: Request, _res: Response, next: NextFunction): void => {
    const raw = req.headers['x-internal-service-token'];
    const supplied = typeof raw === 'string' ? raw.trim() : '';
    if (!expected || !supplied || !timingSafeEquals(supplied, expected)) {
      next(new UnauthorizedError('Invalid or missing internal service token'));
      return;
    }
    next();
  };
}

function parseBody<T>(
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } },
  body: unknown,
): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new ValidationError('Invalid MCP tool arguments');
  }
  return parsed.data;
}

export function createMcpController(mcpService: McpService) {
  const wrap =
    (handler: (scope: McpScopeHeaders, req: Request, requestId?: string) => Promise<unknown>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const scope = parseScope(req);
        const data = await handler(scope, req, getRequestId(req));
        res.status(200).json({ success: true, data });
      } catch (err) {
        if (err instanceof AppError) {
          next(err);
          return;
        }
        next(err);
      }
    };

  return {
    listServices: wrap((scope, req, rid) =>
      mcpService.listServices(scope, parseBody(mcpListServicesSchema, req.body), rid),
    ),
    getServiceHealthHistory: wrap((scope, req, rid) =>
      mcpService.getServiceHealthHistory(scope, parseBody(mcpHealthHistorySchema, req.body), rid),
    ),
    searchLogs: wrap((scope, req, rid) =>
      mcpService.searchLogs(scope, parseBody(mcpSearchLogsSchema, req.body), rid),
    ),
    getMetrics: wrap((scope, req, rid) =>
      mcpService.getMetrics(scope, parseBody(mcpGetMetricsSchema, req.body), rid),
    ),
    getIncidentDetails: wrap((scope, req, rid) =>
      mcpService.getIncidentDetails(scope, parseBody(mcpIncidentDetailsSchema, req.body), rid),
    ),
    listPreviousInvestigations: wrap((scope, req, rid) =>
      mcpService.listPreviousInvestigations(
        scope,
        parseBody(mcpListInvestigationsSchema, req.body),
        rid,
      ),
    ),
    searchKnowledgeBase: wrap((scope, req, rid) =>
      mcpService.searchKnowledgeBase(scope, parseBody(mcpSearchKnowledgeSchema, req.body), rid),
    ),
  };
}
