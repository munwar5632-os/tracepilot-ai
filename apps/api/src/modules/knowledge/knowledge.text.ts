import { createHash } from 'node:crypto';
import { sanitizeText } from '../../lib/log-sanitizer.js';
import { sanitizeEvidenceText } from '../investigations/evidence-builder.js';
import { ValidationError } from '../../lib/errors.js';
export const checksum = (content: string) => createHash('sha256').update(content).digest('hex');

export function sanitizeKnowledgeText(content: string, maxLength = 60000) {
  return sanitizeEvidenceText(
    sanitizeText(
      content
        .replace(
          /^(\s*(?:authorization|cookie|set-cookie|x-api-key|x-tracepilot-key)\s*[:=]).*$/gim,
          '$1 [REDACTED]',
        )
        .replace(/\b([A-Z0-9_]+_(?:PASSWORD|PASSWD|TOKEN|SECRET|KEY))\s*=.*$/gm, '$1=[REDACTED]'),
      maxLength,
    ),
    maxLength * 2,
  );
}

export function normalizeDocument(content: string) {
  if (
    content.length > 60000 ||
    Buffer.byteLength(content, 'utf8') > 120000 ||
    // eslint-disable-next-line no-control-regex -- Explicitly reject binary/control characters in documents.
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd\p{Surrogate}]/u.test(content)
  )
    throw new ValidationError('Invalid or oversized text document');
  const normalized = content
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
  const sanitized = sanitizeKnowledgeText(normalized);
  if (sanitized.length > 60000) throw new ValidationError('Sanitized document exceeds limit');
  if (!sanitized.trim()) throw new ValidationError('Empty document');
  return sanitized;
}

export function fuseRanks<T extends { chunkId: string; score?: number }>(
  semantic: T[],
  keyword: T[],
  limit: number,
  constant = 60,
) {
  const scores = new Map<
    string,
    {
      item: T;
      score: number;
      semanticRank: number | null;
      keywordRank: number | null;
      semanticSimilarity?: number;
      keywordScore?: number;
    }
  >();
  for (const [kind, items] of [
    ['semantic', semantic],
    ['keyword', keyword],
  ] as const) {
    items.forEach((item, index) => {
      const row = scores.get(item.chunkId) ?? {
        item,
        score: 0,
        semanticRank: null,
        keywordRank: null,
      };
      row.score += 1 / (constant + index + 1);
      if (kind === 'semantic') {
        row.semanticRank = index + 1;
        row.semanticSimilarity = item.score;
      } else {
        row.keywordRank = index + 1;
        row.keywordScore = item.score;
      }
      scores.set(item.chunkId, row);
    });
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score || a.item.chunkId.localeCompare(b.item.chunkId))
    .slice(0, limit)
    .map((row, index) => ({
      ...row.item,
      rrfScore: row.score,
      semanticRank: row.semanticRank,
      keywordRank: row.keywordRank,
      semanticSimilarity: row.semanticSimilarity ?? null,
      keywordScore: row.keywordScore ?? null,
      rank: index + 1,
    }));
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'the',
  'to',
  'was',
  'with',
  'after',
  'under',
]);
export function keywordTerms(query: string): string {
  const tokens = query.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? [];
  return [...new Set(tokens.filter((token) => !STOP_WORDS.has(token)))].slice(0, 32).join(' ');
}
