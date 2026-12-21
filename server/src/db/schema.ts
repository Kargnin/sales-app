import { createHash, randomUUID } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import type {
  CollectionReference,
  Transaction,
} from 'firebase-admin/firestore';
import {
  entityIdSchema,
  hasPermission,
  isAvailableShop,
  type AuthPayload,
  type Permission,
  type Product as ProductData,
  type Shop,
  type TenantClosure,
  type TenantSettings,
} from '@sales-app/shared';
import { db } from './connection.js';
import { CommandError } from './errors.js';

export interface Tenant extends Partial<TenantClosure> {
  id: string;
  name: string;
  adminId: string;
  status: 'active' | 'closing' | 'closed';
  settings: TenantSettings;
  teamVersion: number;
  createdAt: string;
}

export interface Identity {
  id: string;
  email: string;
  sid: string;
}

export interface Membership {
  id: string;
  tenantId: string;
  role: AuthPayload['role'];
  username: string;
  email: string;
  phone: string | null;
  status: 'active' | 'inactive' | 'offboarding';
  tokenVersion: number;
  pendingActivation: boolean;
  invitationId?: string;
  createdAt: string;
}

export type Product = ProductData & { nameKey: string };
export type StoredShop = Shop & {
  nameKey: string;
  rejectionReason: string | null;
};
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

// Both provider provisioning and direct creation need the same stable UUID.
// A reservation alone conveys no membership and cannot start a session.
export async function reserveUserId(tx: Transaction, email: string) {
  const ref = db.collection('identityIds').doc(identityKey(email));
  const reservation = await tx.get(ref);
  if (reservation.exists) return entityId(reservation.get('id'));
  const id = randomUUID();
  tx.create(ref, { id });
  return id;
}

export const sessions = db.collection('sessions');

// Deactivate membership and revoke the same sessions used by the Firebase
// rules atomically. Call after all other transaction reads.
export async function removeSessions(tx: Transaction, ...ids: string[]) {
  const owned = await tx.get(sessions.where('userId', 'in', ids));
  for (const session of owned.docs) tx.delete(session.ref);
}

async function checkLiveSession(tx: Transaction, id: string, sid: string) {
  const session = (await tx.get(sessions.doc(sid))).data();
  if (
    session?.userId !== id ||
    typeof session.token !== 'string' ||
    !session.token ||
    !(session.expiresAt instanceof Timestamp) ||
    session.expiresAt.toMillis() <= Date.now()
  )
    throw new CommandError(401, 'Session is no longer active');
}

// Registration has a provider identity but no active membership yet.
export async function checkSession(tx: Transaction, identity: Identity) {
  const [user] = await Promise.all([
    tx.get(db.collection('users').doc(identity.id)),
    checkLiveSession(tx, identity.id, identity.sid),
  ]);
  if (
    user.get('emailVerified') !== true ||
    user.get('email') !== identity.email
  )
    throw new CommandError(401, 'Verified account required');
}

export const memberships = db.collection(
  'memberships',
) as CollectionReference<Membership>;
export const membershipRef = (id: string) => memberships.doc(id);
const tenants = db.collection('tenants') as CollectionReference<Tenant>;
export const tenantRef = (id: string) => tenants.doc(id);
export const shops = (tenantId: string) =>
  tenantRef(tenantId).collection('shops') as CollectionReference<StoredShop>;
export const products = (tenantId: string) =>
  tenantRef(tenantId).collection('products') as CollectionReference<Product>;

// History retains the submitted Shop name. Only a currently available Shop
// can be opened from a Salesman's Visit or Order.
export async function availableShopLink(
  tx: Transaction,
  tenantId: string,
  shopId: string,
) {
  const shop = (await tx.get(shops(tenantId).doc(entityId(shopId)))).data();
  if (shop?.tenantId !== tenantId || shop.id !== shopId)
    throw new CommandError(404, 'Shop not found');
  return isAvailableShop(shop);
}

export function activeTenant(
  actor: AuthPayload,
  user: Membership | undefined,
  tenant: Tenant | undefined,
) {
  if (
    user?.id !== actor.sub ||
    user.status !== 'active' ||
    user.pendingActivation !== false ||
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

// Recheck session and membership in the same transaction as each mutation.
// A concurrent revocation or closure must prevent the mutation from committing.
export async function checkActor(
  tx: Transaction,
  actor: AuthPayload,
  permission?: Permission,
) {
  const [user, tenant] = await Promise.all([
    tx.get(membershipRef(actor.sub)),
    tx.get(tenantRef(actor.tenantId)),
    checkLiveSession(tx, actor.sub, actor.sid),
  ]);
  const current = activeTenant(actor, user.data(), tenant.data());
  if (permission && !hasPermission(actor.role, permission))
    throw new CommandError(403, 'Forbidden: Insufficient permissions');
  return current;
}
