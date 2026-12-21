import { createHash } from 'node:crypto';
import {
  FieldValue,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import { db } from '../db/connection.js';
import { entityId, memberships, tenantRef } from '../db/schema.js';
import { closureDeadline, eraseMember } from './identity-erasure.service.js';
import {
  cancelRetention,
  legalRetention,
  scheduleRetention,
} from './retention.js';
import { removeVisitPhotoObject } from './visit-photo.service.js';

const pageSize = 10;
const seals = db.collection('sealedRecords');

// The closed state is irreversible. All product writes, including those made
// with a public link, read this same document in their transaction.
async function finalizeClosure(tenantId: string, now: string, replay: boolean) {
  const ref = tenantRef(entityId(tenantId));
  return db.runTransaction(async (tx) => {
    const tenant = (await tx.get(ref)).data();
    if (!tenant) return 'gone';
    if (tenant.id !== tenantId) throw new Error('Incorrect Tenant');
    if (tenant.status === 'closed') return 'closed';
    if (
      !replay &&
      (tenant.status !== 'closing' ||
        !tenant.closureRequestedAt ||
        tenant.eraseAfter !== closureDeadline(tenant.closureRequestedAt) ||
        tenant.eraseAfter > now)
    )
      return 'ineligible';
    // A dispute may delay the last page. Remove the business name now.
    tx.update(ref, { status: 'closed', name: FieldValue.delete() });
    return 'closed';
  });
}

// Only an explicit, dated obligation on the individual business record can
// authorize a seal. The receipt ledger and current seals are authoritative
// during restore. Never recreate an old obligation from the restored copy.
function eraseRecord(
  tx: Transaction,
  tenantId: string,
  doc: QueryDocumentSnapshot,
  now: string,
  replay: boolean,
  photo?: DocumentSnapshot,
) {
  if (
    doc.get('tenantId') !== tenantId ||
    !doc.ref.path.startsWith('tenants/' + tenantId + '/')
  )
    throw new Error('Incorrect Tenant on retained record');

  const { legalRetention: obligation, ...record } = doc.data();
  const retention =
    !replay && obligation !== undefined
      ? legalRetention.parse(obligation)
      : null;
  if (retention && retention.until > now) {
    const id = createHash('sha256').update(doc.ref.path).digest('hex');
    tx.create(seals.doc(id), {
      tenantId,
      source: doc.ref.path,
      legalRetention: retention,
      record,
      ...(photo && { photo: photo.data() }),
    });
    scheduleRetention(tx, { kind: 'seal', tenantId, id }, retention.until);
    if (photo) tx.delete(photo.ref);
  } else if (photo) {
    // Keep the object handle until storage confirms absence. Removing the
    // source Visit here serializes the irreversible decision with hold edits.
    tx.update(photo.ref, { state: 'erasing' });
  }
  tx.delete(doc.ref);
}

// Firestore does not cascade into an Order's ledger. Every ledger entry has
// an indexed tenantId, including entries whose parent no longer exists.
async function eraseDocuments(tenantId: string, now: string, replay: boolean) {
  const tenant = tenantRef(tenantId);
  const business = [
    ...['payments', 'corrections', 'refunds'].map((name) =>
      db.collectionGroup(name).where('tenantId', '==', tenantId),
    ),
    ...[
      'orders',
      'shops',
      'shopReferenceLocationRevisions',
      'products',
      'auditLogs',
    ].map((name) => tenant.collection(name)),
  ];
  const operational = [
    ...['orderLinks', 'invitations'].map((name) =>
      db.collection(name).where('tenantId', '==', tenantId),
    ),
    ...[
      'notifications',
      'shopNoticeOutbox',
      'revenue',
      'activeVisits',
      'productNames',
      'activeProducts',
      'commandReceipts',
      'formerMembers',
    ].map((name) => tenant.collection(name)),
  ];

  return db.runTransaction(async (tx) => {
    const [records, projections, signatures] = await Promise.all([
      Promise.all(business.map((query) => tx.get(query.limit(pageSize)))),
      Promise.all(
        operational.map((query) => tx.get(query.select().limit(pageSize))),
      ),
      tx.get(tenant.collection('orderSignatures').limit(pageSize)),
    ]);
    for (const page of records)
      for (const doc of page.docs) eraseRecord(tx, tenantId, doc, now, replay);
    for (const page of projections)
      for (const doc of page.docs) tx.delete(doc.ref);
    // A completed Documenso envelope cannot be erased through ordinary
    // API deletion. Preserve only the handles for operator-verified purge.
    for (const doc of signatures.docs) {
      if (doc.get('tenantId') !== tenantId)
        throw new Error('Incorrect signing Tenant');
      const externalId = entityId(doc.get('externalId'));
      // Offline replay already has the authoritative provider work list.
      if (!replay)
        tx.set(db.collection('documensoPurgeRequests').doc(externalId), {
          envelopeId: doc.get('envelopeId'),
          requestedAt: now,
        });
      tx.delete(doc.ref);
    }
    return [...records, ...projections, signatures].every(
      (page) => page.size < pageSize,
    );
  });
}

async function eraseVisits(tenantId: string, now: string, replay: boolean) {
  const tenant = tenantRef(tenantId);
  const visits = tenant.collection('visits');
  const madeProgress = await db.runTransaction(async (tx) => {
    // Final closure ends operational review without accepting the Visit.
    // A dispute/hold waits for a release or explicit legal disposition. Never
    // let one blocked Visit prevent processing the rest of the Tenant.
    const eligible = replay
      ? visits
      : visits
          .where('legalHold', '==', false)
          .where('disputeOpen', '==', false);
    let candidates = (await tx.get(eligible.limit(pageSize))).docs;
    if (!replay && candidates.length === 0) {
      // An expired obligation never releases an independent hold. Filter the
      // indexed field first, then check canonical UTC instants before sealing.
      const held = await tx.get(
        visits.where('legalRetention.until', '>', now).limit(pageSize),
      );
      candidates = held.docs.filter(
        (visit) =>
          legalRetention.parse(visit.get('legalRetention')).until > now,
      );
    }

    const entries = await Promise.all(
      candidates.map(async (visit) => {
        const photoId = visit.get('photoId');
        if (!photoId) return { visit };
        const photo = await tx.get(
          tenant.collection('visitPhotos').doc(entityId(photoId)),
        );
        if (
          !photo.exists ||
          photo.get('tenantId') !== tenantId ||
          photo.get('visitId') !== visit.id
        )
          throw new Error('Unresolved Visit photo');
        entityId(photo.get('objectId'));
        return { visit, photo };
      }),
    );
    for (const { visit, photo } of entries) {
      eraseRecord(tx, tenantId, visit, now, replay, photo);
      cancelRetention(tx, { kind: 'visit', tenantId, id: visit.id });
    }
    return entries.length > 0;
  });
  if ((await visits.select().limit(1).get()).empty) return true;
  return replay || madeProgress ? false : ('blocked' as const);
}

async function erasePhotos(
  tenantId: string,
  visitsDone: boolean,
  replay: boolean,
) {
  const photos = tenantRef(tenantId).collection('visitPhotos');
  const ready = visitsDone
    ? photos
    : photos.where('state', 'in', [
        'erasing',
        'uploading',
        'ready',
        'cancelled',
        'deleting',
      ]);
  const page = await ready.limit(pageSize).get();
  for (const photo of page.docs) {
    if (photo.get('state') !== 'cancelled') {
      if (photo.get('tenantId') !== tenantId)
        throw new Error('Incorrect Tenant on photo');
      const objectId = entityId(photo.get('objectId'));
      // A backup can contain the draft of an object sealed after the snapshot.
      const protectedObject =
        replay &&
        !(
          await seals
            .where('tenantId', '==', tenantId)
            .where('photo.objectId', '==', objectId)
            .limit(1)
            .get()
        ).empty;
      if (!protectedObject) await removeVisitPhotoObject(tenantId, objectId);
    }
    // No new uploads after closure. A failed removal retains this exact key.
    await photo.ref.delete();
  }
  return page.size < pageSize;
}

// One bounded pass under the worker's Tenant claim. Never acknowledge a
// closure while any independent resource still needs work or is held.
export async function eraseTenant(
  tenantId: string,
  now: string,
  replay: boolean,
) {
  const state = await finalizeClosure(tenantId, now, replay);
  if (state === 'gone') return true;
  if (state !== 'closed') return 'blocked' as const;

  const members = await memberships
    .where('tenantId', '==', tenantId)
    .limit(pageSize)
    .get();
  let membersDone = members.size < pageSize;
  for (const member of members.docs) {
    if (!(await eraseMember(tenantId, member.id, now, replay)))
      membersDone = false;
  }
  const documentsDone = await eraseDocuments(tenantId, now, replay);
  const visitsDone = await eraseVisits(tenantId, now, replay);
  const photosDone = await erasePhotos(tenantId, visitsDone === true, replay);
  if (!membersDone || !documentsDone || !photosDone) return false;
  if (visitsDone !== true) return visitsDone;
  await tenantRef(tenantId).delete();
  return true;
}

export async function expireSeal(
  tenantId: string,
  id: string,
  now: string,
  replay: boolean,
) {
  const ref = seals.doc(id);
  const result = await db.runTransaction(async (tx) => {
    const sealed = (await tx.get(ref)).data();
    if (!sealed) return true;
    if (sealed.tenantId !== tenantId)
      throw new Error('Incorrect Tenant on seal');
    if (!replay && legalRetention.parse(sealed.legalRetention).until > now)
      return 'blocked' as const;
    if (!sealed.photo) {
      tx.delete(ref);
      return true;
    }
    tx.update(ref, { state: 'purging' });
    return entityId(sealed.photo.objectId);
  });
  if (result === true || result === 'blocked') return result;
  await removeVisitPhotoObject(tenantId, result);
  await ref.delete();
  return true;
}
