import type { Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';
import { entityIdSchema, isoDateSchema } from '@sales-app/shared';
import { db } from '../db/connection.js';

export const legalRetention = z
  .object({
    category: z.string().trim().min(1),
    basis: z.string().trim().min(1),
    until: isoDateSchema.transform((value) => new Date(value).toISOString()),
  })
  .strict();

// The same opaque target identifies a single outstanding job and, after
// confirmed removal, a receipt outside the Tenant being erased.
export const retentionTarget = z
  .object({
    kind: z.enum(['visit', 'member', 'tenant', 'seal']),
    tenantId: entityIdSchema,
    id: z.string(),
    invitationId: entityIdSchema.optional(),
  })
  .refine(({ kind, id, tenantId, invitationId }) => {
    if (invitationId && kind !== 'member') return false;
    if (kind === 'tenant') return id === tenantId;
    if (kind === 'seal') return /^[a-f0-9]{64}$/.test(id);
    return entityIdSchema.safeParse(id).success;
  });

export type RetentionTarget = z.infer<typeof retentionTarget>;
export const retentionJobs = db.collection('retentionJobs');
export const retentionReceipts = db.collection('retentionReceipts');
export const retentionKey = ({ kind, tenantId, id }: RetentionTarget) =>
  [kind, tenantId, id].join('_');

export function scheduleRetention(
  tx: Transaction,
  target: RetentionTarget,
  dueAt: string,
) {
  tx.set(retentionJobs.doc(retentionKey(target)), { ...target, dueAt });
}

export function cancelRetention(tx: Transaction, target: RetentionTarget) {
  tx.delete(retentionJobs.doc(retentionKey(target)));
}
