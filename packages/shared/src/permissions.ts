import type { AuthPayload, UserRole } from './types';
import type { Order, Shop } from './schemas';

// A role grants eligibility only. The server authenticates active membership
// and checks the specific resource and its current state on every action.
const admin: readonly UserRole[] = ['admin'];
const salesman: readonly UserRole[] = ['salesman'];
const both: readonly UserRole[] = ['admin', 'salesman'];

const grants = {
  'admin:access': admin,
  'salesman:access': salesman,
  'profile:read': both,
  'profile:edit': both,
  'dashboard:read': both,
  'dashboard:read-all': admin,
  'team:read': admin,
  'team:create': admin,
  'team:invite': admin,
  'team:edit': admin,
  'team:offboard': admin,
  'tenant:settings': admin,
  'tenant:close': admin,
  'products:read': both,
  'products:read-archived': admin,
  'products:create': admin,
  'products:edit': admin,
  'products:archive': admin,
  'products:restore': admin,
  'shops:read': both,
  'shops:read-all': admin,
  'shops:read-submissions': salesman,
  'shops:register': both,
  'shops:edit': admin,
  'shops:correct': salesman,
  'shops:resubmit': salesman,
  'shops:approve': admin,
  'shops:reject': admin,
  'shops:confirm-location': admin,
  'shops:archive': admin,
  'shops:restore': admin,
  'visits:read': both,
  'visits:read-all': admin,
  'visits:start': salesman,
  'visits:complete': salesman,
  'visits:review': admin,
  'visits:force-close': admin,
  'orders:read': both,
  'orders:read-all': admin,
  'orders:submit': both,
  'orders:share': both,
  'orders:request-signature': both,
  'orders:cancel': admin,
  'orders:fulfil': admin,
  'orders:resolve-hold': admin,
  'payments:record': both,
  'payments:correct': admin,
  'payments:read-corrections': admin,
  'refunds:record': both,
  'notifications:read': both,
  'notifications:mark-read': both,
} as const;

export type Permission = keyof typeof grants;

export function hasPermission(role: UserRole, permission: Permission) {
  return Object.hasOwn(grants, permission) && grants[permission].includes(role);
}

type Actor = Pick<AuthPayload, 'sub' | 'tenantId' | 'role'>;
type ShopResource = Pick<
  Shop,
  'tenantId' | 'approvalStatus' | 'archivedAt' | 'registeredByUserId'
>;

export function isAvailableShop(
  shop: Pick<Shop, 'approvalStatus' | 'archivedAt'>,
) {
  return shop.approvalStatus === 'approved' && shop.archivedAt === null;
}

export function canReadShop(actor: Actor, shop: ShopResource) {
  return (
    actor.tenantId === shop.tenantId &&
    hasPermission(actor.role, 'shops:read') &&
    (hasPermission(actor.role, 'shops:read-all') ||
      (shop.registeredByUserId === actor.sub && shop.archivedAt === null) ||
      isAvailableShop(shop))
  );
}

export function canEditShop(actor: Actor, shop: ShopResource) {
  return (
    actor.tenantId === shop.tenantId &&
    shop.archivedAt === null &&
    (hasPermission(actor.role, 'shops:edit') ||
      (hasPermission(actor.role, 'shops:correct') &&
        shop.registeredByUserId === actor.sub &&
        shop.approvalStatus === 'rejected'))
  );
}

type OrderResource = { tenantId: string } & Pick<Order, 'createdByUserId'>;

export function canReadOrder(
  actor: Actor,
  order: OrderResource & Pick<Order, 'cancelledAt' | 'paidAmount'>,
) {
  return (
    actor.tenantId === order.tenantId &&
    hasPermission(actor.role, 'orders:read') &&
    (hasPermission(actor.role, 'orders:read-all') ||
      actor.sub === order.createdByUserId ||
      (order.cancelledAt !== null &&
        order.paidAmount !== '0.00' &&
        hasPermission(actor.role, 'refunds:record')))
  );
}

// DEC-033 and DEC-041 use the same immutable Creator, independently of
// collection, Refund, Shop registration, Visit or ordinary read access.
export function canShareOrder(
  actor: Actor,
  order: OrderResource,
  action: 'orders:share' | 'orders:request-signature',
) {
  return (
    actor.tenantId === order.tenantId &&
    hasPermission(actor.role, action) &&
    (actor.role === 'admin' || order.createdByUserId === actor.sub)
  );
}
