import { z } from 'zod';
export {
  knowledgeDocumentInput as documentInput,
  knowledgeSearchInput as searchInput,
  knowledgeVersionInput as versionInput,
  knowledgeUploadInput as uploadInput,
  type KnowledgeDocumentInput as DocumentInput,
  type KnowledgeSearchInput as SearchInput,
} from '@tracepilot/validation';

const vector = z
  .array(z.number().finite())
  .length(384)
  .refine((v) => Math.abs(Math.sqrt(v.reduce((sum, n) => sum + n * n, 0)) - 1) < 0.01);
export const embedResponse = z.object({
  model: z.literal('sentence-transformers/all-MiniLM-L6-v2'),
  dimensions: z.literal(384),
  embedding: vector,
});
export const indexResponse = embedResponse
  .omit({ embedding: true })
  .extend({
    chunks: z
      .array(
        z.object({
          index: z.number().int().nonnegative(),
          heading: z.string().nullable(),
          hierarchy: z.array(z.string()),
          text: z.string().min(1),
          tokenCount: z.number().int().min(1).max(256),
          checksum: z.string().regex(/^[a-f0-9]{64}$/),
          embedding: vector,
        }),
      )
      .min(1)
      .max(512),
  })
  .refine((v) => v.chunks.every((c, i) => c.index === i));
