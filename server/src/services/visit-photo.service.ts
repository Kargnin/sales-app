import { createHash, randomUUID } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type Transaction,
} from 'firebase-admin/firestore';
import {
  hasPermission,
  isAvailableShop,
  type AuthPayload,
  type UploadedVisitPhoto,
  type VisitPhotoUpload,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import { checkActor, entityId, shops, tenantRef } from '../db/schema.js';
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

async function linkedPhoto(tx: Transaction, tenantId: string, visitId: string) {
  const visitRef = tenantRef(tenantId)
    .collection('visits')
    .doc(entityId(visitId));
  const visit = (await tx.get(visitRef)).data();
  if (visit?.tenantId !== tenantId || visit.id !== visitId || !visit.photoId)
    return null;
  const ref = photoRef(tenantId, visit.photoId);
  const photo = (await tx.get(ref)).data();
  if (
    photo?.tenantId !== tenantId ||
    photo.visitId !== visitId ||
    photo.shopId !== visit.shopId ||
    photo.salesmanId !== visit.salesmanId
  )
    return null;
  return { visitRef, visit, ref, photo };
}

export async function readVisitPhoto(actor: AuthPayload, visitId: string) {
  const key = await db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'visits:read');
      const linked = await linkedPhoto(tx, actor.tenantId, visitId);
      if (
        !linked ||
        linked.photo.state !== 'attached' ||
        (!hasPermission(actor.role, 'visits:read-all') &&
          linked.visit.salesmanId !== actor.sub)
      )
        throw new CommandError(404, 'Photo not found');
      return objectKey(actor.tenantId, linked.photo.objectId);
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
  await visitPhotoStore.remove(objectKey(tenantId, objectId));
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

export async function purgeVisitPhoto(tenantId: string, visitId: string) {
  const claimed = await db.runTransaction(async (tx) => {
    const linked = await linkedPhoto(tx, tenantId, visitId);
    if (!linked) return null;
    const { visit, visitRef, ref, photo } = linked;
    if (
      !['auto_verified', 'admin_accepted', 'admin_rejected'].includes(
        visit.reviewStatus,
      ) ||
      !visit.resolvedAt ||
      visitEvidencePurgeAfter(visit.resolvedAt) > new Date().toISOString() ||
      visit.disputeOpen !== false ||
      visit.legalHold !== false ||
      !['attached', 'purging'].includes(photo.state)
    )
      return null;
    // This transaction serializes the irreversible decision with review/hold
    // changes. 'purging' blocks delivery and survives storage or process failure.
    tx.update(ref, { state: 'purging' });
    return { visitRef, ref, objectId: entityId(photo.objectId) };
  });
  if (!claimed) return;
  const { visitRef, ref, objectId } = claimed;
  await visitPhotoStore.remove(objectKey(tenantId, objectId));
  await db.runTransaction(async (tx) => {
    const photo = (await tx.get(ref)).data();
    if (photo?.state !== 'purging' || photo.objectId !== objectId) return;
    tx.delete(ref);
    // Retain only the fact and time of removal alongside the Visit outcome.
    tx.update(visitRef, {
      photoId: null,
      photoPurgedAt: new Date().toISOString(),
    });
  });
}
