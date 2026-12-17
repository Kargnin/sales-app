import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import type { AuthPayload } from '@sales-app/shared';
import { tenantRef } from '../db/schema.js';

export function recordVisitEvent(
  tx: Transaction,
  actor: AuthPayload,
  visitId: string,
  eventType:
    | 'force_closed'
    | 'late_completion'
    | 'auto_verified'
    | 'admin_accepted'
    | 'admin_rejected',
  createdAt: string,
  reason: string | null = null,
) {
  const { tenantId, sub } = actor;
  const id = randomUUID();
  tx.create(tenantRef(tenantId).collection('auditLogs').doc(id), {
    id,
    tenantId,
    entityType: 'visit',
    entityId: visitId,
    eventType,
    createdAt,
    reason,
    actorUserId: eventType === 'auto_verified' ? null : sub,
  });
}
