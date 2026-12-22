import { z } from 'zod';
const id = z.string().uuid();
export const knowledgeDocumentInput = z
  .object({
    projectId: id.optional(),
    serviceId: id.optional(),
    title: z.string().trim().min(1).max(180),
    description: z.string().max(1000).optional(),
    category: z.string().trim().min(1).max(80).default('troubleshooting'),
    tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    sourceType: z.enum(['markdown', 'text', 'paste']).default('paste'),
    originalFilename: z
      .string()
      .max(180)
      .regex(/^[\p{L}\p{N}_. -]+$/u)
      .optional(),
    content: z.string().min(1).max(60000),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.serviceId && !v.projectId)
      ctx.addIssue({ code: 'custom', message: 'Service requires project' });
    if (
      v.originalFilename &&
      (v.originalFilename.startsWith('.') ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(v.originalFilename) ||
        !/\.(md|txt)$/i.test(v.originalFilename) ||
        (v.sourceType === 'markdown' && !/\.md$/i.test(v.originalFilename)) ||
        (v.sourceType === 'text' && !/\.txt$/i.test(v.originalFilename)))
    ) {
      ctx.addIssue({ code: 'custom', message: 'Invalid file name or extension' });
    }
    // eslint-disable-next-line no-control-regex -- Explicitly reject binary/control characters in documents.
    if (!v.content.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/u.test(v.content))
      ctx.addIssue({ code: 'custom', message: 'Invalid text content' });
  });
export const knowledgeSearchInput = z
  .object({
    query: z.string().trim().min(1).max(1000),
    projectId: id.optional(),
    serviceId: id.optional(),
    category: z.string().max(80).optional(),
    tag: z.string().max(60).optional(),
    mode: z.enum(['semantic', 'keyword', 'hybrid']).default('hybrid'),
    limit: z.coerce.number().int().min(1).max(20).default(5),
  })
  .strict();
export const knowledgeVersionInput = z.object({ content: z.string().min(1).max(60000) }).strict();
export type KnowledgeDocumentInput = z.infer<typeof knowledgeDocumentInput>;
export type KnowledgeSearchInput = z.infer<typeof knowledgeSearchInput>;

export const knowledgeUploadInput = z
  .object({
    metadata: z.record(z.unknown()),
    base64: z
      .string()
      .max(160000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict();
