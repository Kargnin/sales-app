import { createHash } from 'node:crypto';
import type {
  CollectionReference,
  Transaction,
} from 'firebase-admin/firestore';
import {
  entityIdSchema,
  hasPermission,
  type AuthPayload,
  type Permission,
  type Product as ProductData,
  type Shop,
} from '@sales-app/shared';
import { db } from './connection.js';
import { CommandError } from './errors.js';

export interface Tenant {
  id: string;
  name: string;
  adminId: string;
  status: 'active' | 'closing' | 'closed';
  visitTimeoutMinutes: number;
  createdAt: string;
}

export interface Membership {
  id: string;
  tenantId: string;
  role: AuthPayload['role'];
  username: string;
  email: string | null;
  phone: string | null;
  status: 'active' | 'inactive';
  tokenVersion: number;
  passwordHash: string;
  createdAt: string;
}

export type Product = ProductData & { nameKey: string };
export type {
  Shop,
  ShopReferenceLocationRevision as Revision,
} from '@sales-app/shared';

// Firestore doc() accepts nested paths. Request parameters must select one document.
export function entityId(value: unknown) {
  const parsed = entityIdSchema.safeParse(value);
  if (!parsed.success)
    throw new CommandError(400, 'Invalid resource identifier');
  return parsed.data;
}

export const identityKey = (value: string) =>
  createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
export const memberships = db.collection(
  'memberships',
) as CollectionReference<Membership>;
export const membershipRef = (id: string) => memberships.doc(id);
const tenants = db.collection('tenants') as CollectionReference<Tenant>;
export const tenantRef = (id: string) => tenants.doc(id);
export const shops = (tenantId: string) =>
  tenantRef(tenantId).collection('shops') as CollectionReference<Shop>;
export const products = (tenantId: string) =>
  tenantRef(tenantId).collection('products') as CollectionReference<Product>;

export function activeTenant(
  actor: AuthPayload,
  user: Membership | undefined,
  tenant: Tenant | undefined,
) {
  if (
    user?.id !== actor.sub ||
    user.status !== 'active' ||
    user.tenantId !== actor.tenantId ||
    user.role !== actor.role ||
    !Number.isInteger(user.tokenVersion) ||
    user.tokenVersion !== actor.tokenVersion ||
    (actor.role !== 'admin' && actor.role !== 'salesman') ||
    tenant?.status !== 'active' ||
    tenant.id !== actor.tenantId ||
    !entityIdSchema.safeParse(tenant.adminId).success ||
    (actor.role === 'admin') !== (tenant.adminId === actor.sub)
  ) {
    throw new CommandError(401, 'Session is no longer active');
  }
  return tenant;
}

// Recheck membership in the same transaction as each business mutation.
// A concurrent revocation or closure must prevent the mutation from committing.
export async function checkActor(
  tx: Transaction,
  actor: AuthPayload,
  permission?: Permission,
) {
  const [user, tenant] = await Promise.all([
    tx.get(membershipRef(actor.sub)),
    tx.get(tenantRef(actor.tenantId)),
  ]);
  const current = activeTenant(actor, user.data(), tenant.data());
  if (permission && !hasPermission(actor.role, permission))
    throw new CommandError(403, 'Forbidden: Insufficient permissions');
  return current;
}
