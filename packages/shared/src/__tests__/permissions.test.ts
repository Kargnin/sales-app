import { describe, expect, it } from 'vitest';
import {
  canEditShop,
  canReadShop,
  canReadOrder,
  canShareOrder,
  hasPermission,
} from '../permissions';

const admin = { tenantId: 'A', sub: 'admin', role: 'admin' } as const;
const creator = { tenantId: 'A', sub: 'sales', role: 'salesman' } as const;
const colleague = { ...creator, sub: 'colleague' };
const outsider = { ...admin, tenantId: 'B' };

describe('Staff permissions', () => {
  it('separates role trees and denies generic Order mutations', () => {
    expect(hasPermission('admin', 'admin:access')).toBe(true);
    expect(hasPermission('salesman', 'salesman:access')).toBe(true);
    expect(hasPermission('admin', 'salesman:access')).toBe(false);
    expect(hasPermission('salesman', 'admin:access')).toBe(false);
    for (const role of ['admin', 'salesman'] as const) {
      // @ts-expect-error Submitted Order contents have no mutation permission.
      expect(hasPermission(role, 'orders:edit')).toBe(false);
    }
  });

  it('keeps Team, lifecycle and correction actions with the Admin', () => {
    for (const action of [
      'team:create',
      'team:invite',
      'team:edit',
      'team:offboard',
      'tenant:settings',
      'tenant:close',
      'shops:approve',
      'shops:reject',
      'shops:confirm-location',
      'shops:archive',
      'products:edit',
      'products:restore',
      'visits:review',
      'visits:force-close',
      'orders:cancel',
      'orders:fulfil',
      'orders:resolve-hold',
      'payments:correct',
      'payments:read-corrections',
    ] as const) {
      expect(hasPermission('admin', action)).toBe(true);
      expect(hasPermission('salesman', action)).toBe(false);
    }
  });

  it('allows a Salesman to correct only their own rejected, unarchived submission', () => {
    const rejected = {
      tenantId: 'A',
      registeredByUserId: creator.sub,
      approvalStatus: 'rejected',
      archivedAt: null,
    } as const;
    const approved = { ...rejected, approvalStatus: 'approved' } as const;
    expect(canEditShop(creator, rejected)).toBe(true);
    expect(canEditShop(creator, approved)).toBe(false);
    expect(canReadShop(colleague, rejected)).toBe(false);
    expect(canReadShop(colleague, approved)).toBe(true);
    expect(canEditShop(colleague, rejected)).toBe(false);
    expect(
      canEditShop(creator, { ...rejected, archivedAt: '2026-12-16T12:00:00Z' }),
    ).toBe(false);
    expect(canEditShop(outsider, rejected)).toBe(false);
    expect(canReadShop(outsider, approved)).toBe(false);
  });

  it('keeps Refund access separate from Order sharing and Documenso', () => {
    const order = {
      tenantId: 'A',
      createdByUserId: creator.sub,
      paidAmount: '1.00',
      cancelledAt: '2026-12-16T12:00:00Z',
    };
    expect(canReadOrder(colleague, order)).toBe(true);
    expect(canReadOrder(colleague, { ...order, cancelledAt: null })).toBe(
      false,
    );
    expect(canReadOrder(outsider, order)).toBe(false);
    for (const action of [
      'orders:share',
      'orders:request-signature',
    ] as const) {
      expect(canShareOrder(admin, order, action)).toBe(true);
      expect(canShareOrder(creator, order, action)).toBe(true);
      expect(canShareOrder(colleague, order, action)).toBe(false);
      expect(canShareOrder(outsider, order, action)).toBe(false);
    }
  });
});
