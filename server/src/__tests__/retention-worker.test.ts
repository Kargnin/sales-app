import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/connection.js';
import { tenantRef } from '../db/schema.js';
import {
  retentionJobs,
  retentionKey,
  retentionReceipts,
} from '../services/retention.js';
import {
  checkRetentionReady,
  replayRetention,
  runRetentionBatch,
} from '../services/retention-worker.js';
import { visitPhotoStore } from '../services/visit-photo-store.js';
import { updateVisitRetention } from '../services/visit-photo.service.js';

const resolvedAt = '2023-03-01T09:20:00.000Z';
const due = '2024-03-01T09:20:00.000Z';
const retry = '2024-03-01T09:25:00.000Z';

async function resolvedVisit(photo = false) {
  const tenantId = randomUUID();
  const id = randomUUID();
  const target = { kind: 'visit' as const, tenantId, id };
  const tenant = tenantRef(tenantId);
  const visit = tenant.collection('visits').doc(id);
  const shopId = randomUUID();
  const salesmanId = randomUUID();
  const media = tenant.collection('visitPhotos').doc(randomUUID());
  const objectId = randomUUID();
  const key = 'visit-photos/' + tenantId + '/' + objectId;
  const data = {
    tenantId,
    id,
    shopId,
    salesmanId,
    shopName: 'Synthetic',
    referenceLocationRevisionId: randomUUID(),
    timeoutMinutes: 30,
    startedAt: '2023-03-01T08:00:00.000Z',
    expiresAt: '2023-03-01T08:30:00.000Z',
    endedAt: '2023-03-01T08:30:00.000Z',
    sessionStatus: 'expired',
    reviewStatus: 'review_required',
    reviewedByUserId: randomUUID(),
    reviewReason: 'Reviewed in person',
    policyVersion: 1,
    notes: 'Synthetic evidence annotation',
    hadLivePhoto: photo,
    missingPhotoReason: photo ? null : 'permission_denied',
    photoId: photo ? media.id : null,
    readingCount: 1,
    failureReasons: ['missing_readings'],
    disputeOpen: false,
    legalHold: false,
    evidence: { readings: [{ latitude: 18, longitude: 74 }] },
    evidenceCapturedAt: '2023-03-01T07:59:30.000Z',
  };
  await db.runTransaction(async (tx) => {
    tx.create(tenant, {
      id: tenantId,
      status: 'active',
      name: 'Synthetic',
      adminId: randomUUID(),
      teamVersion: 1,
      settings: { visitSessionTimeoutMinutes: 30 },
      createdAt: data.startedAt,
    });
    if (photo)
      tx.create(media, {
        tenantId,
        salesmanId,
        shopId,
        visitId: id,
        objectId,
        state: 'attached',
      });
    tx.create(visit, data);
  });
  await db.runTransaction((tx) =>
    updateVisitRetention(
      tx,
      tenantId,
      id,
      { reviewStatus: 'admin_accepted' },
      resolvedAt,
    ),
  );
  if (photo) await visitPhotoStore.put(key, Buffer.from('synthetic'));
  const receipt = retentionReceipts.doc(retentionKey(target));
  const job = retentionJobs.doc(receipt.id);
  return { target, visit, media, receipt, job, key };
}

afterEach(() => vi.restoreAllMocks());

describe('Server retention and restore', () => {
  it('uses the resolution anniversary, rechecks review and holds, and strips precise GPS even without a photo', async () => {
    expect(db.databaseId).toBe('retention-worker');
    const { visit, job, receipt, target } = await resolvedVisit();
    const before = '2024-03-01T09:19:59.999Z';
    expect((await visit.get()).get('purgeAfter')).toBe(due);
    await runRetentionBatch(before);
    expect((await visit.get()).get('evidence')).toBeDefined();

    await runRetentionBatch(due);
    const summary = (await visit.get()).data();
    expect(summary).toMatchObject({
      reviewStatus: 'admin_accepted',
      notes: null,
      reviewReason: 'Reviewed in person',
      evidencePurgedAt: due,
      readingCount: 1,
      hadLivePhoto: false,
    });
    expect(summary).not.toHaveProperty('evidence');
    expect(summary).not.toHaveProperty('evidenceCapturedAt');
    expect((await job.get()).exists).toBe(false);
    expect((await receipt.get()).data()).toEqual({
      ...target,
      completedAt: due,
    });
  });

  it('defers unchanged holds for one hour while processing other due Visits', async () => {
    const ready = await resolvedVisit();
    const deferred = await Promise.all(
      [
        { reviewStatus: 'review_required' },
        { legalHold: true },
        { disputeOpen: true },
        { resolvedAt: '2024-02-28T01:00:00.000Z' },
      ].map(async (block) => {
        const record = await resolvedVisit();
        await record.visit.update(block);
        return record;
      }),
    );
    await runRetentionBatch(due);
    expect((await ready.receipt.get()).exists).toBe(true);
    const hourLater = '2024-03-01T10:20:00.000Z';
    for (const { job, receipt, visit } of deferred) {
      expect((await receipt.get()).exists).toBe(false);
      expect((await visit.get()).get('evidence')).toBeDefined();
      const deadline =
        (await visit.get()).get('resolvedAt') === resolvedAt
          ? hourLater
          : '2025-02-28T01:00:00.000Z';
      expect((await job.get()).get('dueAt')).toBe(deadline);
    }
    const held = deferred[1];
    const first = await held.job.get();
    await runRetentionBatch('2024-03-01T10:19:59.999Z');
    expect((await held.job.get()).updateTime).toEqual(first.updateTime);
    await runRetentionBatch(hourLater);
    expect((await held.job.get()).get('dueAt')).toBe(
      '2024-03-01T11:20:00.000Z',
    );
  });

  it('retains a documented obligation until expiry and fails closed on malformed dates', async () => {
    const { visit, job, receipt } = await resolvedVisit();
    const law = { category: 'Synthetic', basis: 'Test protection' };
    await visit.update({ legalRetention: { ...law, until: 'invalid' } });
    await expect(runRetentionBatch(due)).rejects.toThrow(
      'Retention work failed',
    );
    const until = '2024-03-01T09:25:00.001Z';
    await visit.update({ legalRetention: { ...law, until } });
    await runRetentionBatch(retry);
    expect((await receipt.get()).exists).toBe(false);
    expect((await job.get()).get('dueAt')).toBe(until);
    await runRetentionBatch(until);
    expect((await receipt.get()).exists).toBe(true);
  });

  it('serializes hold and review changes with the irreversible storage decision', async () => {
    const { target, visit, receipt, job } = await resolvedVisit(true);
    const change = (fields: Parameters<typeof updateVisitRetention>[3]) =>
      db.runTransaction((tx) =>
        updateVisitRetention(tx, target.tenantId, visit.id, fields),
      );
    await change({ legalHold: true });
    await runRetentionBatch(due);
    expect((await receipt.get()).exists).toBe(false);
    expect((await visit.get()).get('purgeAfter')).toBe(due);
    await change({ legalHold: false });
    expect((await job.get()).get('dueAt')).toBe(due);
    const remove = visitPhotoStore.remove;
    vi.spyOn(visitPhotoStore, 'remove').mockImplementationOnce(async (key) => {
      await expect(change({ legalHold: true })).rejects.toThrow(
        'removal has started',
      );
      await expect(change({ reviewStatus: 'admin_accepted' })).rejects.toThrow(
        'removal has started',
      );
      return remove(key);
    });
    await runRetentionBatch(due);
    expect((await receipt.get()).exists).toBe(true);
    await expect(change({ disputeOpen: true })).rejects.toThrow(
      'removal has started',
    );
  });

  it('claims the photo once, keeps the job during a storage outage and lets other work finish', async () => {
    const failed = await resolvedVisit(true);
    const other = await resolvedVisit();
    const remove = vi
      .spyOn(visitPhotoStore, 'remove')
      .mockRejectedValueOnce(new Error('storage failure'));
    const passes = await Promise.allSettled([
      runRetentionBatch(due),
      runRetentionBatch(due),
    ]);
    expect(passes.filter((pass) => pass.status === 'rejected')).toHaveLength(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect((await failed.job.get()).get('dueAt')).toBe(retry);
    expect((await failed.receipt.get()).exists).toBe(false);
    expect((await failed.media.get()).get('state')).toBe('purging');
    expect((await failed.visit.get()).get('evidenceState')).toBe('purging');
    expect((await other.receipt.get()).exists).toBe(true);
    await runRetentionBatch(due);
    expect(remove).toHaveBeenCalledTimes(1);
    await runRetentionBatch(retry);
    await runRetentionBatch(retry);
    expect(remove).toHaveBeenCalledTimes(2);
    expect((await failed.media.get()).exists).toBe(false);
    expect((await failed.visit.get()).get('evidence')).toBeUndefined();
    expect((await failed.receipt.get()).get('completedAt')).toBe(retry);
    await expect(visitPhotoStore.get(failed.key)).rejects.toThrow();
  });

  it('keeps a restore locked on an old backup, missing ledger or failed removal and permits replay after repair', async () => {
    const { visit, media, key, receipt } = await resolvedVisit(true);
    const backup = (await visit.get()).data()!;
    const original = (await media.get()).data()!;
    await runRetentionBatch(retry);
    expect((await receipt.get()).exists).toBe(true);
    await visit.set({ ...backup, legalHold: true });
    await media.set(original);
    await visitPhotoStore.put(key, Buffer.from('synthetic'));
    const marker = db.doc('retentionControl/restore');
    const receiptCount = (await retentionReceipts.count().get()).data().count;
    await marker.set({
      snapshotAt: '2024-01-01T00:00:00.000Z',
      receiptCount,
      sealCount: 0,
    });
    await expect(replayRetention(retry)).rejects.toThrow('restore window');
    await marker.update({ snapshotAt: due, receiptCount: receiptCount + 1 });
    await expect(replayRetention(retry)).rejects.toThrow(
      'Incomplete retention ledger',
    );
    await marker.update({ receiptCount, sealCount: 1 });
    await expect(replayRetention(retry)).rejects.toThrow(
      'Incomplete retention ledger',
    );
    await marker.update({ sealCount: 0 });
    vi.spyOn(visitPhotoStore, 'remove').mockRejectedValueOnce(
      new Error('storage failure'),
    );
    await expect(replayRetention('2024-03-01T09:26:00.000Z')).rejects.toThrow(
      'storage failure',
    );
    await expect(checkRetentionReady()).rejects.toThrow(
      'Retention replay required',
    );
    await replayRetention('2024-03-01T09:26:00.000Z');
    await checkRetentionReady();
    expect((await visit.get()).get('evidence')).toBeUndefined();
    expect((await media.get()).exists).toBe(false);
    await expect(visitPhotoStore.get(key)).rejects.toThrow();
    await runRetentionBatch('2024-04-05T09:24:59.999Z');
    expect((await receipt.get()).exists).toBe(true);
    await runRetentionBatch('2024-04-05T09:25:00.000Z');
    expect((await receipt.get()).exists).toBe(false);
  });
});
