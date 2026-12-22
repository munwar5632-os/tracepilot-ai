import type { RequestHandler, Request } from 'express';
import { z, ZodError } from 'zod';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { hasPermission } from '../../authorization/role-permissions.js';
import { ValidationError } from '../../lib/errors.js';
import { documentInput, searchInput, uploadInput, versionInput } from './knowledge.validation.js';
import type { KnowledgeService } from './knowledge.service.js';

export function createKnowledgeController(service: KnowledgeService) {
  const wrap =
    (handler: (req: Request) => Promise<unknown>): RequestHandler =>
    async (req, res, next) => {
      try {
        res.json({ success: true, data: await handler(req) });
      } catch (err) {
        next(err instanceof ZodError ? new ValidationError('Invalid knowledge request') : err);
      }
    };
  const parseId = (value: unknown) => z.string().uuid().parse(value);
  const ws = (req: Request) => parseId(req.params.workspaceId);
  const doc = (req: Request) => parseId(req.params.documentId);
  const ready = (req: Request) =>
    !hasPermission(req.workspaceAccess?.role, PERMISSIONS.KNOWLEDGE_CREATE);
  return {
    create: wrap((req) => service.create(ws(req), req.auth!.userId, documentInput.parse(req.body))),
    upload: wrap((req) => {
      const body = uploadInput.parse(req.body);
      let content: string;
      try {
        const bytes = Buffer.from(body.base64, 'base64');
        if (bytes.toString('base64') !== body.base64) throw Error();
        content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw new ValidationError('Invalid UTF-8 or base64 upload');
      }
      return service.create(
        ws(req),
        req.auth!.userId,
        documentInput.parse({ ...body.metadata, content }),
      );
    }),
    list: wrap((req) => service.list(ws(req), ready(req))),
    detail: wrap((req) => service.find(ws(req), doc(req), ready(req), !ready(req))),
    versions: wrap((req) => service.versions(ws(req), doc(req), ready(req))),
    version: wrap((req) =>
      service.version(ws(req), doc(req), parseId(req.params.versionId), ready(req)),
    ),
    chunks: wrap((req) =>
      service.chunks(ws(req), doc(req), parseId(req.params.versionId), ready(req)),
    ),
    replace: wrap((req) =>
      service.replace(ws(req), doc(req), req.auth!.userId, versionInput.parse(req.body).content),
    ),
    reindex: wrap((req) => service.replace(ws(req), doc(req), req.auth!.userId)),
    archive: wrap((req) => service.archive(ws(req), doc(req), req.auth!.userId)),
    search: wrap((req) => service.search(ws(req), searchInput.parse(req.body))),
    incidentSearch: wrap(async (req) => {
      const query = await service.incidentQuery(ws(req), parseId(req.params.incidentId));
      return service.search(ws(req), searchInput.parse({ ...query, mode: 'hybrid' }));
    }),
  };
}
