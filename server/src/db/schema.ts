import { createHash } from 'node:crypto';
import type {
  CollectionReference,
  Transaction,
} from 'firebase-admin/firestore';
import type {
  AuthPayload,
  CreateProductInput,
  CreateShopInput,
} from '@sales-app/shared';
import { z } from 'zod';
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

interface CatalogEntry {
  id: string;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  updatedByUserId: string;
  archivedAt: string | null;
  archivedByUserId: string | null;
  version: number;
}

export type Product = CatalogEntry &
  CreateProductInput & { createdByUserId: string; nameKey: string };
export type Revision = CreateShopInput['referenceLocation'] & {
  id: string;
  shopId: string;
  tenantId: string;
  revisionNumber: number;
  proposedByUserId: string;
  serverReceivedAt: string;
  confirmationStatus: 'pending' | 'confirmed';
  confirmedByUserId: string | null;
  confirmedAt: string | null;
  trustStatus: 'untrusted' | 'trusted';
  trustPolicyVersion: number;
};
export interface Shop extends CatalogEntry {
  name: string;
  primaryPhone: string;
  addressLine: string | null;
  registeredByUserId: string;
  approvalStatus: 'approved' | 'pending_approval' | 'rejected';
  currentReferenceLocationRevisionId: string;
  referenceLocation: Revision;
}

// Firestore doc() accepts nested paths. Request parameters must select one document.
const uuid = z.string().uuid();
export function entityId(value: unknown) {
  const parsed = uuid.safeParse(value);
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

// Recheck membership in the same transaction as each business mutation.
// A concurrent revocation or closure must prevent the mutation from committing.
export async function checkActor(tx: Transaction, actor: AuthPayload) {
  const [userDoc, tenantDoc] = await Promise.all([
    tx.get(membershipRef(actor.sub)),
    tx.get(tenantRef(actor.tenantId)),
  ]);
  const user = userDoc.data();
  const tenant = tenantDoc.data();
  if (
    !user ||
    user.status !== 'active' ||
    user.tenantId !== actor.tenantId ||
    user.role !== actor.role ||
    user.tokenVersion !== actor.tokenVersion ||
    tenant?.status !== 'active' ||
    (actor.role === 'admin' && tenant.adminId !== actor.sub)
  ) {
    throw new CommandError(401, 'Session is no longer active');
  }
  return tenant;
}
