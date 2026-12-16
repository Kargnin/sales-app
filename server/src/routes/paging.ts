import type { Request } from 'express';
import { z } from 'zod';
import { CommandError } from '../db/errors.js';

const parameters = z.object({
  page: z.coerce.number().int().positive(),
  limit: z.coerce.number().int().positive().max(100).default(10),
});

export function pageOf(req: Request) {
  if (req.query.page === undefined) return;
  const result = parameters.safeParse(req.query);
  if (!result.success) throw new CommandError(400, 'Invalid page or limit');
  const { page, limit } = result.data;
  return {
    limit,
    offset: (page - 1) * limit,
    pagination: (totalCount: number) => ({
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      currentPage: page,
      limit,
    }),
  };
}

// Preserve the current paginated response shape without reading every matching
// document into memory. Firestore breaks ordering ties with the document ID.
export async function readList<T>(
  query: import('firebase-admin/firestore').Query<T>,
  req: Request,
  key: string,
  project: (data: T) => unknown = (data) => data,
) {
  const page = pageOf(req);
  if (!page) {
    const limit = z.coerce
      .number()
      .int()
      .positive()
      .max(100)
      .default(50)
      .safeParse(req.query.limit);
    if (!limit.success) throw new CommandError(400, 'Invalid limit');
    const snapshot = await query.limit(limit.data).get();
    return snapshot.docs.map((doc) => project(doc.data()));
  }
  const [docs, count] = await Promise.all([
    query.limit(page.limit).offset(page.offset).get(),
    query.count().get(),
  ]);
  return {
    [key]: docs.docs.map((doc) => project(doc.data())),
    pagination: page.pagination(count.data().count),
  };
}
