import {
  entityIdSchema,
  isoDateSchema,
  noticeSchema,
  type Shop,
  z,
} from '@sales-app/shared';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { v5 as uuid } from 'uuid';
import { db } from '../db/connection.js';
import { membershipRef, tenantRef } from '../db/schema.js';
import { notifyUser } from './notification.service.js';

export type ShopEvent =
  | {
      eventType:
        | 'pending_approval'
        | 'approved'
        | 'resubmitted'
        | 'edited'
        | 'archived'
        | 'restored';
    }
  | { eventType: 'rejected'; reason: string; cancelledOrderCount: number };

const outbox = 'shopNoticeOutbox';
const queuedNotice = z
  .object({
    tenantId: entityIdSchema,
    userId: entityIdSchema,
    role: z.enum(['admin', 'salesman']),
    createdAt: isoDateSchema,
    notice: noticeSchema.extend({ type: z.literal('shop_approval') }),
  })
  .strict();

// One event per Shop version. Its inbox row has the same UUID even on a retry.
const eventId = (shop: Shop) => uuid('shop:' + shop.version, shop.id);

export function recordShopEvent(
  tx: Transaction,
  shop: Shop,
  adminId: string,
  event: ShopEvent,
) {
  const id = eventId(shop);
  const tenant = tenantRef(shop.tenantId);
  const { eventType } = event;
  tx.create(tenant.collection('auditLogs').doc(id), {
    id,
    tenantId: shop.tenantId,
    actorUserId: shop.updatedByUserId,
    entityType: 'shop',
    entityId: shop.id,
    version: shop.version,
    createdAt: shop.updatedAt,
    eventType,
    ...(eventType === 'rejected'
      ? { reason: event.reason, cancelledOrderCount: event.cancelledOrderCount }
      : { reason: null }),
  });

  const pending =
    eventType === 'pending_approval' || eventType === 'resubmitted';
  if (!pending && eventType !== 'approved' && eventType !== 'rejected') return;
  if (shop.registeredByUserId === adminId) return;

  tx.create(tenant.collection(outbox).doc(id), {
    tenantId: shop.tenantId,
    userId: pending ? adminId : shop.registeredByUserId,
    role: pending ? 'admin' : 'salesman',
    createdAt: shop.updatedAt,
    notice: {
      type: 'shop_approval',
      relatedEntityId: shop.id,
      title: pending ? 'Shop needs approval' : 'Shop ' + eventType,
      message: pending
        ? shop.name + ' has been submitted for review.'
        : shop.name + ' was ' + eventType + '.',
    },
  } satisfies z.infer<typeof queuedNotice>);
}

async function dispatch(ref: DocumentReference) {
  try {
    await db.runTransaction(async (tx) => {
      const queued = await tx.get(ref);
      if (!queued.exists) return;
      const { tenantId, userId, role, notice, createdAt } = queuedNotice.parse(
        queued.data(),
      );
      const tenant = tenantRef(tenantId);
      if (ref.parent.parent?.path !== tenant.path)
        throw new Error('Incorrect Tenant on Shop notice');
      const [business, recipient] = await Promise.all([
        tx.get(tenant),
        tx.get(membershipRef(userId)),
      ]);
      const member = recipient.data();
      if (
        business.get('id') === tenantId &&
        business.get('status') === 'active' &&
        (business.get('adminId') === userId) === (role === 'admin') &&
        member?.id === userId &&
        member.tenantId === tenantId &&
        member.role === role &&
        member.status === 'active' &&
        member.pendingActivation === false
      ) {
        notifyUser(tx, tenantId, userId, notice, ref.id, createdAt);
      }
      // A concurrent retry sees an absent job. Ineligible recipients are
      // skipped permanently, even if reactivated later.
      tx.delete(ref);
    });
  } catch {
    // The Shop has already committed. Leave the notice for the next pass.
    console.error('Shop notification delivery failed. Will retry.');
  }
}

export function dispatchShopNotice(shop: Shop) {
  return dispatch(
    tenantRef(shop.tenantId).collection(outbox).doc(eventId(shop)),
  );
}

export async function runShopNoticeBatch() {
  const page = await db
    .collectionGroup(outbox)
    .orderBy('createdAt')
    .select()
    .limit(25)
    .get();
  for (const job of page.docs) await dispatch(job.ref);
}
