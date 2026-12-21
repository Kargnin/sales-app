import { describe, expect, it } from 'vitest';
import {
  fieldVisitSessionsQuerySchema,
  isTeamRefundFilter,
  notificationQuerySchema,
  orderQuerySchema,
  paginationSchema,
  productQuerySchema,
  shopMapQuerySchema,
  shopQuerySchema,
  teamQuerySchema,
  visitQuerySchema,
} from '../index';

const cursor = 'x'.repeat(80);

describe('Bounded list requests', () => {
  it('requires a nonempty numeric map viewport without paging or caller scope', () => {
    const world = { north: 90, south: -90, west: -180, east: 180 };
    expect(shopMapQuerySchema.parse(world)).toEqual(world);
    for (const invalid of [
      { north: undefined },
      { north: '90' },
      { north: 91 },
      { south: -91 },
      { south: 30, north: 20 },
      { south: 90 },
      { west: -181 },
      { east: 181 },
      { west: 180 },
      { east: -180, west: 180 },
      { limit: 25 },
      { page: 2 },
      { cursor },
      { sort: 'name_desc' },
      { tenantId: 'other' },
      { submissions: true },
    ])
      expect(
        shopMapQuerySchema.safeParse({ ...world, ...invalid }).success,
      ).toBe(false);
  });

  it('limits discovery across Creators to cancelled Orders with effective collections', () => {
    for (const status of ['due', 'partially_refunded', 'refunded'] as const)
      expect(isTeamRefundFilter(status)).toBe(true);
    for (const status of [
      undefined,
      'cancelled',
      'not_required',
      'paid',
      'unpaid',
      'partially_paid',
      'pending_collection',
    ] as const)
      expect(isTeamRefundFilter(status)).toBe(false);
  });

  it.each([
    shopQuerySchema,
    productQuerySchema,
    orderQuerySchema,
    visitQuerySchema,
    fieldVisitSessionsQuerySchema,
    teamQuerySchema,
    notificationQuerySchema,
  ])('enforces the same strict page and cursor bounds', (schema) => {
    expect(schema.parse({})).toMatchObject({ page: 1, limit: 10 });
    expect(schema.parse({ page: '100', limit: 100 })).toMatchObject({
      page: 100,
      limit: 100,
    });
    expect(schema.parse({ cursor, limit: '5' })).toMatchObject({
      cursor,
      limit: 5,
    });
    for (const bad of [101, '0', '1.5', '1e1', ' ', true, ['5']]) {
      expect(schema.safeParse({ page: bad }).success).toBe(false);
      expect(schema.safeParse({ limit: bad }).success).toBe(false);
    }
    for (const invalid of [
      { cursor, page: 1 },
      { cursor: 'invalid' },
      { tenantId: 'x' },
    ])
      expect(schema.safeParse(invalid).success).toBe(false);
  });

  it('requires a continuation or explicit end, even beyond the direct page bound', () => {
    const page = {
      currentPage: 101,
      limit: 5,
      totalPages: 103,
      totalCount: 512,
    };
    expect(paginationSchema.safeParse(page).success).toBe(false);
    expect(
      paginationSchema.parse({ ...page, nextCursor: cursor }).currentPage,
    ).toBe(101);
    expect(
      paginationSchema.parse({ ...page, currentPage: 103, nextCursor: null })
        .nextCursor,
    ).toBeNull();
  });

  it.each([orderQuerySchema, visitQuerySchema, notificationQuerySchema])(
    'accepts nonempty UTC intervals and normalizes bounds to database precision',
    (schema) => {
      const from = '2026-12-15T18:30:00Z';
      const until = '2026-12-16T18:30:00Z';
      expect(schema.parse({ from, until })).toMatchObject({
        from: '2026-12-15T18:30:00.000Z',
        until: '2026-12-16T18:30:00.000Z',
      });
      for (const invalid of [
        { from: '2026-12-16' },
        { from: until, until: from },
        { from, until: from },
      ])
        expect(schema.safeParse(invalid).success).toBe(false);
    },
  );

  it('only accepts supported filters', () => {
    expect(
      shopQuerySchema.safeParse({ approvalStatus: 'pending' }).success,
    ).toBe(false);
    expect(teamQuerySchema.safeParse({ status: 'disabled' }).success).toBe(
      false,
    );
    expect(notificationQuerySchema.safeParse({ isRead: 'yes' }).success).toBe(
      false,
    );
    expect(visitQuerySchema.safeParse({ salesmanId: 'other' }).success).toBe(
      false,
    );
    expect(orderQuerySchema.safeParse({ status: 'overdue' }).success).toBe(
      false,
    );
    for (const status of [
      'paid',
      'pending_collection',
      'partially_refunded',
      'preparing',
    ])
      expect(orderQuerySchema.parse({ status }).status).toBe(status);
  });
});
