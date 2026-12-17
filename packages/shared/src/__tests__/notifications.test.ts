import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  notificationListSchema,
  notificationReadAllInputSchema,
  notificationReadAllSchema,
  notificationSchema,
} from '../index';

const row = {
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  isRead: false,
  title: 'Shop needs approval',
  message: 'Corner Store has been submitted for review.',
  type: 'shop_approval',
  relatedEntityId: randomUUID(),
  destination: 'shop_review',
};

it('binds notification destinations to their source type and an opaque resource ID', () => {
  expect(notificationSchema.parse(row)).toEqual(row);
  for (const change of [
    { type: 'new_visit' },
    { destination: 'order_detail' },
    { destination: 'https://example.org' },
    { relatedEntityId: '+919999999999' },
    { userId: randomUUID() },
    { tenantId: randomUUID() },
    { readAt: row.createdAt },
  ]) {
    expect(notificationSchema.safeParse({ ...row, ...change }).success).toBe(
      false,
    );
  }
});

it('requires a bounded page, unread total and read-through token, with explicit continuation of read-all', () => {
  const readThrough = 'a'.repeat(80);
  const page = {
    notifications: [row],
    pagination: {
      currentPage: 1,
      totalPages: 1,
      totalCount: 1,
      limit: 10,
      nextCursor: null,
    },
    readThrough,
    unreadCount: 1,
  };
  expect(notificationListSchema.parse(page)).toEqual(page);
  for (const change of [
    { notifications: Array(101).fill(row) },
    { unreadCount: -1 },
    { readThrough: undefined },
    { readThrough: row.createdAt },
  ])
    expect(
      notificationListSchema.safeParse({ ...page, ...change }).success,
    ).toBe(false);
  expect(
    notificationReadAllInputSchema.safeParse({
      readThrough,
      userId: randomUUID(),
    }).success,
  ).toBe(false);
  expect(notificationReadAllSchema.safeParse({ success: true }).success).toBe(
    false,
  );
});
