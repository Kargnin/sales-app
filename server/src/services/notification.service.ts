import type { AuthPayload, Notice } from '@sales-app/shared';
import { randomUUID } from 'node:crypto';
import {
  FieldValue,
  Timestamp,
  type Transaction,
} from 'firebase-admin/firestore';
import { db } from '../db/connection.js';
import {
  checkActor,
  membershipRef,
  tenantRef,
  type Tenant,
} from '../db/schema.js';

interface Recipients {
  tenantId: string;
  active: Set<string>;
}

// Resolve the bounded set before the command's first write. Changes to a
// recipient's membership then conflict with the same transaction as delivery.
export async function notificationRecipients(
  tx: Transaction,
  tenant: Tenant,
  ids: string[],
): Promise<Recipients> {
  const members = await tx.getAll(...[...new Set(ids)].map(membershipRef));
  const active = new Set<string>();
  for (const doc of members) {
    const member = doc.data();
    if (
      tenant.status === 'active' &&
      member?.id === doc.id &&
      member.tenantId === tenant.id &&
      member.role === (tenant.adminId === doc.id ? 'admin' : 'salesman') &&
      member.status === 'active' &&
      member.pendingActivation === false
    )
      active.add(doc.id);
  }
  return { tenantId: tenant.id, active };
}

// Commit a notification with its source write or consumption of its outbox entry.
export function notifyUser(
  tx: Transaction,
  { tenantId, active }: Recipients,
  userId: string,
  notice: Notice,
  id: string = randomUUID(),
  createdAt = new Date().toISOString(),
) {
  if (!active.has(userId)) return;
  tx.create(tenantRef(tenantId).collection('notifications').doc(id), {
    ...notice,
    id,
    tenantId,
    userId,
    isRead: false,
    createdAt,
    // A queued Shop event can predate a read-all even when delivered later.
    deliveredAt: FieldValue.serverTimestamp(),
  });
}

export const inbox = (actor: AuthPayload) =>
  tenantRef(actor.tenantId)
    .collection('notifications')
    .where('userId', '==', actor.sub);

export const unread = (actor: AuthPayload) =>
  inbox(actor).where('isRead', '==', false);

const markRead = () => ({ isRead: true, readAt: FieldValue.serverTimestamp() });

export function readNotification(actor: AuthPayload, id: string) {
  const ref = tenantRef(actor.tenantId).collection('notifications').doc(id);
  return db.runTransaction(async (tx) => {
    await checkActor(tx, actor, 'notifications:mark-read');
    const notification = (await tx.get(ref)).data();
    if (
      notification?.tenantId === actor.tenantId &&
      notification.userId === actor.sub &&
      !notification.isRead
    )
      tx.update(ref, markRead());
  });
}

export function readNotificationsThrough(
  actor: AuthPayload,
  through: Timestamp,
) {
  const limit = 200;
  const pending = unread(actor)
    .where('deliveredAt', '<=', through)
    .select()
    .limit(limit + 1);
  return db.runTransaction(async (tx) => {
    await checkActor(tx, actor, 'notifications:mark-read');
    const page = await tx.get(pending);
    for (const doc of page.docs.slice(0, limit)) tx.update(doc.ref, markRead());
    return { success: true, hasMore: page.size > limit };
  });
}

// Only acknowledged rows have readAt. No new delivery can reuse their IDs.
export const notificationCleanupLimit = 100;
export function cleanupReadNotifications(now = Date.now()) {
  const cutoff = Timestamp.fromMillis(now - 90 * 86_400_000);
  const expired = db
    .collectionGroup('notifications')
    .where('readAt', '<=', cutoff)
    .select()
    .limit(notificationCleanupLimit);
  return db.runTransaction(async (tx) => {
    const page = await tx.get(expired);
    for (const doc of page.docs) tx.delete(doc.ref);
    return page.size;
  });
}
