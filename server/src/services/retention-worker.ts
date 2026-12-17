import { randomUUID } from 'node:crypto';
import { FieldPath, type DocumentReference } from 'firebase-admin/firestore';
import { isoDateSchema } from '@sales-app/shared';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { eraseMember } from './identity-erasure.service.js';
import { eraseTenant, expireSeal } from './tenant-erasure.service.js';
import { purgeVisitEvidence } from './visit-photo.service.js';
import {
  retentionJobs,
  retentionKey,
  retentionReceipts,
  retentionTarget,
  scheduleRetention,
  type RetentionTarget,
} from './retention.js';

const batchSize = 25;
const day = 86_400_000;

function dispatch(
  { kind, tenantId, id, invitationId }: RetentionTarget,
  now: string,
  replay: boolean,
) {
  switch (kind) {
    case 'visit':
      return purgeVisitEvidence(tenantId, id, now, replay);
    case 'member':
      return eraseMember(tenantId, id, now, replay, invitationId);
    case 'tenant':
      return eraseTenant(tenantId, now, replay);
    case 'seal':
      return expireSeal(tenantId, id, now, replay);
  }
}

async function runJob(ref: DocumentReference, now = new Date().toISOString()) {
  const claim = randomUUID();
  const target = await db.runTransaction(async (tx) => {
    const job = await tx.get(ref);
    if (!job.exists || job.get('dueAt') > now) return;
    const item = retentionTarget.parse(job.data());
    if (retentionKey(item) !== ref.id) throw new Error('Invalid retention job');
    // The next due time is also the lease deadline. Crashes and failed
    // external calls leave the job discoverable without a separate reaper.
    tx.update(ref, {
      claim,
      dueAt: new Date(Date.parse(now) + 5 * 60_000).toISOString(),
    });
    return item;
  });
  if (!target) return;

  // Each handler rechecks the actual lifecycle and holds in a transaction.
  // Never perform external effects from inside a retryable transaction.
  const done = await dispatch(target, now, false);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).get('claim') !== claim) return;
    // Full pages can continue on the next pass. A known deadline or an
    // hourly hold check keeps blocked records out of the minute queue.
    if (done === false) return scheduleRetention(tx, target, now);
    if (typeof done === 'string') {
      const dueAt =
        done === 'blocked'
          ? new Date(Date.parse(now) + 3_600_000).toISOString()
          : done;
      return scheduleRetention(tx, target, dueAt);
    }
    tx.delete(ref);
    // A superseded Visit belongs to the Tenant eraser. It has no receipt yet.
    if (done)
      tx.set(retentionReceipts.doc(ref.id), { ...target, completedAt: now });
  });
}

export async function runRetentionBatch(now?: string) {
  const startedAt = now ?? new Date().toISOString();
  const due = await retentionJobs
    .where('dueAt', '<=', startedAt)
    .limit(batchSize)
    .get();
  let failed = false;
  for (const job of due.docs) {
    try {
      await runJob(job.ref, now);
    } catch {
      failed = true;
    }
  }
  // Keep tombstones past the maximum supported 30-day recovery window.
  const cutoff = new Date(Date.parse(startedAt) - 35 * day).toISOString();
  const expired = await retentionReceipts
    .where('completedAt', '<=', cutoff)
    .limit(batchSize)
    .get();
  if (!expired.empty) {
    const batch = db.batch();
    for (const doc of expired.docs) batch.delete(doc.ref);
    await batch.commit();
  }
  if (failed) throw new Error('Retention work failed');
}

// The operator stages the latest ledger and this marker on the isolated
// restore target. Only a complete successful replay unlocks server startup.
const restore = db.doc('retentionControl/restore');

export async function checkRetentionReady() {
  if ((await restore.get()).exists)
    throw new Error('Retention replay required');
}

export async function replayRetention(now = new Date().toISOString()) {
  const marker = await restore.get();
  const count = z.number().int().nonnegative();
  const { snapshotAt, receiptCount, sealCount } = z
    .object({
      snapshotAt: isoDateSchema,
      receiptCount: count,
      sealCount: count,
    })
    .parse(marker.data());
  const age = Date.parse(now) - Date.parse(snapshotAt);
  if (age < 0 || age > 30 * day)
    throw new Error('Outside the supported restore window');
  const [ledger, seals] = await Promise.all([
    retentionReceipts.count().get(),
    db.collection('sealedRecords').count().get(),
  ]);
  if (ledger.data().count !== receiptCount || seals.data().count !== sealCount)
    throw new Error('Incomplete retention ledger');
  const receipts = retentionReceipts
    .orderBy(FieldPath.documentId())
    .limit(batchSize);
  let page = await receipts.get();
  let seen = 0;
  while (!page.empty) {
    for (const doc of page.docs) {
      const target = retentionTarget.parse(doc.data());
      const completedAt = isoDateSchema.parse(doc.get('completedAt'));
      if (doc.id !== retentionKey(target) || completedAt > now)
        throw new Error('Invalid retention receipt');
      // During offline replay false means a bounded page made progress.
      // Invalid or unverifiable state throws, leaving the marker in place.
      let result;
      do {
        result = await dispatch(target, now, true);
      } while (result === false);
      if (typeof result === 'string')
        throw new Error('Retention replay blocked');
      seen++;
    }
    page = await receipts.startAfter(page.docs[page.size - 1]).get();
  }
  if (seen !== receiptCount) throw new Error('Incomplete retention ledger');
  await restore.delete({ lastUpdateTime: marker.updateTime });
}
