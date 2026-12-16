import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { tenantRef } from '../db/schema.js';

interface Notice {
  title: string;
  message: string;
  type: 'shop_approval' | 'new_visit' | 'new_order' | 'order_status';
  relatedEntityId: string;
}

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
