import type { Query } from 'firebase-admin/firestore';
import type { PageQuery } from '@sales-app/shared';

// Fetch just one page. Firestore breaks ordering ties with the document ID.
export async function readList<T>(
  query: Query<T>,
  { page, limit }: PageQuery,
  key: string,
  project: (data: T) => unknown = (data) => data,
) {
  const [docs, count] = await Promise.all([
    query
      .limit(limit)
      .offset((page - 1) * limit)
      .get(),
    query.count().get(),
  ]);
  const totalCount = count.data().count;
  return {
    [key]: docs.docs.map((doc) => project(doc.data())),
    pagination: {
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      currentPage: page,
      limit,
    },
  };
}
