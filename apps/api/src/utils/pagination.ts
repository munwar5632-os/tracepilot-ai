import { z } from 'zod';
import { ValidationError } from '../lib/errors.js';

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

export const paginationQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(MAX_PAGE_LIMIT, `Limit must be at most ${MAX_PAGE_LIMIT}.`)
    .default(DEFAULT_PAGE_LIMIT),
  cursor: z.string().min(1).max(512).optional(),
  search: z.string().trim().max(120).optional(),
});

export interface TimeIdCursor {
  ts: string;
  id: string;
}

const cursorPayloadSchema = z.object({
  ts: z.string().datetime({ offset: true }),
  id: z.string().uuid(),
});

export function encodeCursor(timestamp: Date, id: string): string {
  const payload: TimeIdCursor = {
    ts: timestamp.toISOString(),
    id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): { timestamp: Date; id: string } {
  let parsedJson: unknown;
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    parsedJson = JSON.parse(decoded);
  } catch {
    throw new ValidationError('Invalid pagination cursor.', [
      { field: 'cursor', message: 'Cursor format is invalid.' },
    ]);
  }

  const parsed = cursorPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new ValidationError('Invalid pagination cursor.', [
      { field: 'cursor', message: 'Cursor payload is invalid.' },
    ]);
  }

  return {
    timestamp: new Date(parsed.data.ts),
    id: parsed.data.id,
  };
}

export interface CursorPageMeta {
  mode: 'cursor';
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export function buildCursorPage<T extends { id: string }>(
  rows: T[],
  limit: number,
  getTimestamp: (row: T) => Date,
): { items: T[]; pagination: CursorPageMeta } {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(getTimestamp(last), last.id) : null;
  return {
    items,
    pagination: {
      mode: 'cursor',
      nextCursor,
      hasMore,
      limit,
    },
  };
}
