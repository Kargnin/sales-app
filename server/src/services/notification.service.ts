import type { Notice } from '@sales-app/shared';
import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { tenantRef } from '../db/schema.js';

// Commit a notification with its source write or consumption of its outbox entry.
export function notifyUser(
  tx: Transaction,
  tenantId: string,
  userId: string,
  notice: Notice,
  id: string = randomUUID(),
  createdAt = new Date().toISOString(),
) {
  tx.create(tenantRef(tenantId).collection('notifications').doc(id), {
    ...notice,
    id,
    tenantId,
    userId,
    isRead: false,
    createdAt,
  });
}
