import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import {
  FieldPath,
  type Query,
  type Transaction,
} from 'firebase-admin/firestore';
import type { AuthPayload, PageQuery } from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';

export function searchPrefix<T>(
  query: Query<T>,
  field: string,
  value?: string,
) {
  if (!value) return query;
  const prefix = value.toLowerCase();
  return query
    .where(field, '>=', prefix)
    .where(field, '<=', prefix + '\u{10ffff}');
}

export function inDateRange<T>(
  query: Query<T>,
  field: string,
  { from, until }: { from?: string; until?: string },
) {
  if (from) query = query.where(field, '>=', from);
  if (until) query = query.where(field, '<', until);
  return query;
}

// Encrypt the boundary because names and timestamps must stay out of URLs.
// Binding the original scope prevents reusing a position for a different list.
const cursorKey = createHmac('sha256', config.BETTER_AUTH_SECRET)
  .update('list-cursor')
  .digest();
type Position = { page: number; values: (string | number)[] };

export function encodeCursor(scope: Buffer, position: object) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cursorKey, iv);
  cipher.setAAD(scope);
  const bytes = cipher.update(JSON.stringify(position));
  return Buffer.concat([
    iv,
    bytes,
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64url');
}

export function decodeCursor<T>(scope: Buffer, cursor: string): T {
  try {
    const bytes = Buffer.from(cursor, 'base64url');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      cursorKey,
      bytes.subarray(0, 12),
    );
    cipher.setAAD(scope);
    cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(
      Buffer.concat([
        cipher.update(bytes.subarray(12, -16)),
        cipher.final(),
      ]).toString(),
    );
  } catch {
    throw new CommandError(400, 'Invalid cursor for this list');
  }
}

type Sort = [string, 'asc' | 'desc'];

export async function readList<T>(
  query: Query<T>,
  { page, limit, cursor, ...filters }: PageQuery,
  actor: AuthPayload,
  key: string,
  sort: [Sort, ...Sort[]],
  project: (data: T) => unknown = (data) => data,
  metadata?: (
    tx: Transaction,
    rows: () => Promise<T[]>,
  ) => Promise<Record<string, unknown>>,
) {
  const scope = Buffer.from(
    JSON.stringify([
      actor.tenantId,
      actor.sub,
      actor.role,
      key,
      sort,
      limit,
      filters,
    ]),
  );
  const after = cursor ? decodeCursor<Position>(scope, cursor) : null;
  const currentPage = after ? after.page : page;
  for (const [field, direction] of sort)
    query = query.orderBy(field, direction);
  query = query.orderBy(FieldPath.documentId(), sort.at(-1)![1]);
  const window = after
    ? query.startAfter(...after.values)
    : query.offset((page - 1) * limit);

  // The count and page share one snapshot. Read one extra row to detect
  // remaining results even if earlier records changed between requests.
  const [docs, count, extra] = await db.runTransaction(
    (tx) => {
      const docs = tx.get(window.limit(limit + 1));
      // Callers resolving fields from this page can share the same snapshot.
      const rows = async () =>
        (await docs).docs.slice(0, limit).map((doc) => doc.data());
      return Promise.all([docs, tx.get(query.count()), metadata?.(tx, rows)]);
    },
    { readOnly: true },
  );
  const totalCount = count.data().count;
  const last = docs.docs[limit - 1];
  return {
    ...extra,
    [key]: docs.docs.slice(0, limit).map((doc) => project(doc.data())),
    pagination: {
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      currentPage,
      limit,
      nextCursor:
        docs.size > limit
          ? encodeCursor(scope, {
              page: currentPage + 1,
              values: [...sort.map(([field]) => last.get(field)), last.id],
            })
          : null,
    },
  };
}
