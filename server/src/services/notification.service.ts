import type { Notice } from '@sales-app/shared';
import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { tenantRef } from '../db/schema.js';

// Keep the notification and the originating business write in one commit.
export function notifyUser(
  tx: Transaction,
  tenantId: string,
  userId: string,
  notice: Notice,
) {
  const id = randomUUID();
  tx.create(tenantRef(tenantId).collection('notifications').doc(id), {
    ...notice,
    id,
    tenantId,
    userId,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
}
