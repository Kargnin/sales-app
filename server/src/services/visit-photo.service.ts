import { createHash, randomUUID } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type Transaction,
} from 'firebase-admin/firestore';
import {
  entityIdSchema,
  hasPermission,
  isoDateSchema,
  visitSchema,
  versionSchema,
  z,
  isAvailableShop,
  type AuthPayload,
  type UploadedVisitPhoto,
  type VisitPhotoUpload,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import { checkActor, entityId, shops, tenantRef } from '../db/schema.js';
import { legalRetention, scheduleRetention } from './retention.js';
import { validateVisitPhoto, visitPhotoStore } from './visit-photo-store.js';

const photoRef = (tenantId: string, mediaId: string) =>
  tenantRef(tenantId).collection('visitPhotos').doc(entityId(mediaId));
// A Salesman can cancel before a draft exists, without reserving another
// Salesman's ID. This composite key cannot collide with a photo UUID.
const cancellationRef = (ref: DocumentReference, actor: AuthPayload) =>
  ref.parent.doc(actor.sub + '_' + ref.id);
const objectKey = (tenantId: string, objectId: string) =>
  'visit-photos/' + entityId(tenantId) + '/' + entityId(objectId);
const day = 24 * 60 * 60 * 1000;

export function removeVisitPhotoObject(tenantId: string, objectId: string) {
  return visitPhotoStore.remove(objectKey(tenantId, objectId));
}

export async function uploadVisitPhoto(
  actor: AuthPayload,
  { shopId, ...receipt }: VisitPhotoUpload,
  bytes: Buffer,
) {
  const { tenantId, sub } = actor;
  const ref = photoRef(tenantId, receipt.mediaId);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const { width, height, jpeg } = await validateVisitPhoto(bytes);

  // Reserve before writing any bytes, so a crash leaves a discoverable draft.
  // A server-generated object ID separates each new upload from old cleanup jobs.
  const objectId = await db.runTransaction(async (tx) => {
    await checkActor(tx, actor, 'visits:start');
    const shop = (await tx.get(shops(tenantId).doc(shopId))).data();
    if (shop?.tenantId !== tenantId)
      throw new CommandError(404, 'Shop not found');
    if (!isAvailableShop(shop))
      throw new CommandError(409, 'This shop is unavailable for visits');

    const draft = (await tx.get(ref)).data();
    const now = Date.now();
    if (draft) {
      if (draft.tenantId !== tenantId || draft.salesmanId !== sub)
        throw new CommandError(404, 'Photo not found');
      if (
        draft.shopId !== shopId ||
        draft.capturedAt !== receipt.capturedAt ||
        draft.digest !== digest ||
        !['uploading', 'ready'].includes(draft.state) ||
        draft.cleanupAfter <= new Date(now).toISOString()
      )
        throw new CommandError(409, 'This upload ID is unavailable');
      if (draft.state === 'ready') return null;
      tx.update(ref, { pendingWrites: FieldValue.increment(1) });
      return entityId(draft.objectId);
    }
    const cancelled = await tx.get(cancellationRef(ref, actor));
    if (cancelled.get('cleanupAfter') > new Date(now).toISOString())
      throw new CommandError(409, 'This upload was cancelled');
    const id = randomUUID();
    tx.create(ref, {
      ...receipt,
      tenantId,
      salesmanId: sub,
      shopId,
      objectId: id,
      digest,
      width,
      height,
      sizeBytes: jpeg.length,
      serverReceivedAt: new Date(now).toISOString(),
      state: 'uploading',
      pendingWrites: 1,
      cleanupAfter: new Date(now + day).toISOString(),
    });
    return id;
  });
  if (objectId === null) return receipt;

  // Conditional creation makes retrying after an unknown storage outcome safe.
  await visitPhotoStore.put(objectKey(tenantId, objectId), jpeg);
  await db.runTransaction(async (tx) => {
    await checkActor(tx, actor, 'visits:start');
    const draft = (await tx.get(ref)).data();
    if (
      draft?.objectId !== objectId ||
      !['uploading', 'ready'].includes(draft.state) ||
      draft.cleanupAfter <= new Date().toISOString()
    )
      throw new CommandError(409, 'This upload is no longer available');
    tx.update(ref, { state: 'ready', pendingWrites: FieldValue.increment(-1) });
  });
  return receipt;
}

// Called after all reads in Visit start. A failed start leaves the photo ready
// for another attempt. An attached photo is never eligible for draft cleanup.
export async function attachVisitPhoto(
  tx: Transaction,
  actor: AuthPayload,
  shopId: string,
  visitId: string,
  photo: UploadedVisitPhoto,
) {
  const ref = photoRef(actor.tenantId, photo.mediaId);
  const draft = (await tx.get(ref)).data();
  if (
    draft?.tenantId !== actor.tenantId ||
    draft.salesmanId !== actor.sub ||
    draft.shopId !== shopId ||
    draft.source !== photo.source ||
    draft.capturedAt !== photo.capturedAt
  )
    throw new CommandError(404, 'Photo not found');
  if (draft.state !== 'ready' || draft.cleanupAfter <= new Date().toISOString())
    throw new CommandError(409, 'Photo is not available for attachment');
  tx.update(ref, {
    visitId,
    state: 'attached',
    cleanupAfter: FieldValue.delete(),
    pendingWrites: FieldValue.delete(),
    digest: FieldValue.delete(),
  });
}

export async function linkedPhoto(
  tx: Transaction,
  tenantId: string,
  visitId: string,
) {
  const visitRef = tenantRef(tenantId)
    .collection('visits')
    .doc(entityId(visitId));
  const visit = (await tx.get(visitRef)).data();
  if (!visit) return null;
  if (visit.tenantId !== tenantId || visit.id !== visitId)
    throw new CommandError(404, 'Visit not found');
  if (!visit.photoId) return { visitRef, visit, linked: null };
  const ref = photoRef(tenantId, visit.photoId);
  const photo = (await tx.get(ref)).data();
  if (
    photo?.tenantId !== tenantId ||
    photo.visitId !== visitId ||
    photo.shopId !== visit.shopId ||
    photo.salesmanId !== visit.salesmanId
  )
    throw new CommandError(404, 'Photo not found');
  return { visitRef, visit, linked: { ref, photo } };
}

export async function readVisitPhoto(actor: AuthPayload, visitId: string) {
  const key = await db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'visits:read');
      const detail = await linkedPhoto(tx, actor.tenantId, visitId);
      if (
        !detail?.linked ||
        detail.linked.photo.state !== 'attached' ||
        (!hasPermission(actor.role, 'visits:read-all') &&
          detail.visit.salesmanId !== actor.sub)
      )
        throw new CommandError(404, 'Photo not found');
      return objectKey(actor.tenantId, detail.linked.photo.objectId);
    },
    { readOnly: true },
  );
  return visitPhotoStore.get(key);
}

async function discardDraft(ref: DocumentReference, actor?: AuthPayload) {
  const tenantId = ref.parent.parent!.id;
  const objectId = await db.runTransaction(async (tx) => {
    if (actor) await checkActor(tx, actor, 'visits:start');
    const draft = (await tx.get(ref)).data();
    const now = Date.now();
    if (draft?.state === 'cancelled') {
      if (draft.cleanupAfter <= new Date(now).toISOString()) tx.delete(ref);
      return;
    }
    // Keep the cancellation across validation and object removal. A rejected
    // cancellation below aborts the entire transaction, including this marker.
    if (actor)
      tx.set(cancellationRef(ref, actor), {
        state: 'cancelled',
        cleanupAfter: new Date(now + day).toISOString(),
      });
    if (!draft) return;
    if (
      draft.tenantId !== tenantId ||
      (actor && draft.salesmanId !== actor.sub)
    )
      throw new CommandError(404, 'Photo not found');
    if (!['uploading', 'ready', 'deleting'].includes(draft.state)) {
      if (actor) throw new CommandError(409, 'Cannot discard a saved photo');
      return;
    }
    if (
      (!actor || draft.state === 'deleting') &&
      draft.cleanupAfter > new Date(now).toISOString()
    )
      return;
    // A retry can finish before the original PUT. Block attachment immediately
    // and let all unconfirmed writes time out before deleting the shared object.
    if (draft.state !== 'deleting' && draft.pendingWrites > 0) {
      tx.update(ref, {
        state: 'deleting',
        cleanupAfter: new Date(now + 5 * 60_000).toISOString(),
      });
      return;
    }
    tx.update(ref, {
      state: 'deleting',
      cleanupAfter: new Date(now + 60_000).toISOString(),
    });
    return entityId(draft.objectId);
  });
  if (!objectId) return;
  await removeVisitPhotoObject(tenantId, objectId);
  await db.runTransaction(async (tx) => {
    const draft = (await tx.get(ref)).data();
    if (draft?.objectId === objectId && draft.state === 'deleting')
      tx.delete(ref);
  });
}

export function cancelVisitPhotoUpload(actor: AuthPayload, mediaId: string) {
  return discardDraft(photoRef(actor.tenantId, mediaId), actor);
}

export async function cleanupVisitPhotoUploads() {
  const due = await db
    .collectionGroup('visitPhotos')
    .where('cleanupAfter', '<=', new Date().toISOString())
    .limit(50)
    .get();
  for (const doc of due.docs) await discardDraft(doc.ref);
}

// Internal boundary for the retention worker. Resolution starts the calendar
// year, never capture, upload or Session expiry. No HTTP purge command exists.
export function visitEvidencePurgeAfter(resolvedAt: string) {
  const deadline = new Date(resolvedAt);
  deadline.setUTCFullYear(deadline.getUTCFullYear() + 1);
  return deadline.toISOString();
}

// Private server-only write boundary. Review and hold changes contend with
// the irreversible decision on the same Visit. A hold never resets its age.
export async function updateVisitRetention(
  tx: Transaction,
  tenantId: string,
  visitId: string,
  change:
    | { reviewStatus: 'admin_accepted' | 'admin_rejected' }
    | { legalHold: boolean }
    | { disputeOpen: boolean },
  now = new Date().toISOString(),
) {
  const ref = tenantRef(tenantId).collection('visits').doc(entityId(visitId));
  const visit = (await tx.get(ref)).data();
  if (visit?.tenantId !== tenantId || visit.id !== visitId)
    throw new CommandError(404, 'Visit not found');
  if (visit.evidenceState === 'purging' || visit.evidencePurgedAt)
    throw new CommandError(409, 'Visit evidence removal has started');
  // Releasing a hold wakes the responsible job without moving an annual
  // deadline earlier. Final closure owns all remaining Tenant records.
  if (
    ('legalHold' in change && visit.legalHold && !change.legalHold) ||
    ('disputeOpen' in change && visit.disputeOpen && !change.disputeOpen)
  ) {
    const tenant = await tx.get(tenantRef(tenantId));
    if (tenant.get('status') === 'closed')
      scheduleRetention(tx, { kind: 'tenant', tenantId, id: tenantId }, now);
    else if (visit.resolvedAt)
      scheduleRetention(
        tx,
        { kind: 'visit', tenantId, id: visitId },
        visitEvidencePurgeAfter(visit.resolvedAt),
      );
  }
  if ('legalHold' in change) tx.update(ref, { legalHold: change.legalHold });
  else if ('disputeOpen' in change)
    tx.update(ref, { disputeOpen: change.disputeOpen });
  else {
    if (visit.reviewStatus !== 'review_required' || visit.resolvedAt)
      throw new CommandError(409, 'Visit review already resolved');
    tx.update(ref, {
      reviewStatus: change.reviewStatus,
      readyForReview: false,
      ...scheduleVisitPurge(tx, tenantId, visitId, now),
    });
  }
}

// An on-time automatic completion and a final review use the same clock.
// Call only after checking the unresolved Visit in the command transaction.
export function scheduleVisitPurge(
  tx: Transaction,
  tenantId: string,
  visitId: string,
  resolvedAt: string,
) {
  const purgeAfter = visitEvidencePurgeAfter(resolvedAt);
  scheduleRetention(tx, { kind: 'visit', tenantId, id: visitId }, purgeAfter);
  return { resolvedAt, purgeAfter };
}

// Preserve operational Visit fields and the review outcome explicitly. Never
// copy the raw capture, coordinates or derived device/fix metadata by default.
const visitSummary = visitSchema
  .extend({
    resolvedAt: isoDateSchema,
    reviewedByUserId: entityIdSchema.optional(),
    orderId: entityIdSchema.optional(),
    reviewReason: z.string().nullable().optional(),
    policyVersion: versionSchema,
    forceClosedByUserId: entityIdSchema.optional(),
    forceCloseReason: z.string().optional(),
    lateCompletedAt: isoDateSchema.nullable().optional(),
  })
  .strip()
  .transform((visit) => ({
    ...visit,
    notes: null,
    shopNameKey: visit.shopName.toLowerCase(),
    readyForReview: false,
    photoId: null,
    disputeOpen: false,
    legalHold: false,
  }));

export async function purgeVisitEvidence(
  tenantId: string,
  visitId: string,
  now: string,
  replay: boolean,
) {
  const claimed = await db.runTransaction(async (tx) => {
    const tenant = await tx.get(tenantRef(tenantId));
    if (!replay && (!tenant.exists || tenant.get('status') === 'closed'))
      return null;
    const detail = await linkedPhoto(tx, tenantId, visitId);
    if (!detail) return null;
    const { visitRef, visit, linked } = detail;
    if (visit.evidencePurgedAt) return true;
    if (!replay) {
      if (
        !['auto_verified', 'admin_accepted', 'admin_rejected'].includes(
          visit.reviewStatus,
        ) ||
        !visit.resolvedAt ||
        visit.disputeOpen !== false ||
        visit.legalHold !== false
      )
        return 'blocked';
      const anniversary = visitEvidencePurgeAfter(visit.resolvedAt);
      if (anniversary > now) return anniversary;
      if (visit.legalRetention !== undefined) {
        const { until } = legalRetention.parse(visit.legalRetention);
        if (until > now) return until;
      }
    }
    const summary = {
      ...visitSummary.parse(visit),
      evidencePurgedAt: now,
    };
    if (!linked) {
      tx.set(visitRef, summary);
      return true;
    }
    const { ref, photo } = linked;
    if (!['attached', 'purging'].includes(photo.state))
      throw new Error('Invalid attached Visit photo state');
    // Committing this state blocks delivery and subsequent hold or review edits.
    tx.update(visitRef, { evidenceState: 'purging' });
    tx.update(ref, { state: 'purging' });
    return { ref, visitRef, objectId: entityId(photo.objectId) };
  });
  if (typeof claimed !== 'object' || !claimed) return claimed;
  const { ref, visitRef, objectId } = claimed;
  await removeVisitPhotoObject(tenantId, objectId);
  return db.runTransaction(async (tx) => {
    const detail = await linkedPhoto(tx, tenantId, visitId);
    if (!detail) return null;
    const { visit, linked } = detail;
    if (visit.evidencePurgedAt) return true;
    if (
      visit.evidenceState !== 'purging' ||
      linked?.photo.state !== 'purging' ||
      linked.photo.objectId !== objectId
    )
      throw new Error('Visit evidence changed during removal');
    tx.delete(ref);
    tx.set(visitRef, {
      ...visitSummary.parse(visit),
      evidencePurgedAt: now,
      photoPurgedAt: now,
    });
    return true;
  });
}
