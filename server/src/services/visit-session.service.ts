import { randomUUID } from 'node:crypto';
import type { DocumentData, Transaction } from 'firebase-admin/firestore';
import {
  isAvailableShop,
  visitCompletionReceiptSchema,
  visitForceCloseReceiptSchema,
  visitSchema,
  visitSubmissionStatusSchema,
  type AuthPayload,
  type CreateVisitCommand,
  type Submission,
  type VisitForceCloseCommand,
} from '@sales-app/shared';
import { runCommand } from '../db/commands.js';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import { checkActor, entityId, shops, tenantRef } from '../db/schema.js';
import { notificationRecipients, notifyUser } from './notification.service.js';
import { visibleShop } from './shop.service.js';
import { evaluateVisitEvidence } from './visit-evidence.service.js';
import { attachVisitPhoto, scheduleVisitPurge } from './visit-photo.service.js';
import { recordVisitEvent } from './visit-events.js';

// A read never mutates the Shop lock. Its deadline still applies until
// the next command records the expiry or another Session acquires the Shop.
export function sessionExpired(visit: DocumentData, serverTime: string) {
  return visit.sessionStatus === 'active' && visit.expiresAt <= serverTime;
}

export function currentVisit(
  data: DocumentData,
  serverTime = new Date().toISOString(),
) {
  const visit = visitSchema.strip().parse(data);
  if (data.evidenceState === 'purging' || data.evidencePurgedAt)
    visit.notes = null;
  if (sessionExpired(visit, serverTime)) {
    visit.sessionStatus = 'expired';
    visit.endedAt = visit.expiresAt;
  }
  return visit;
}

const startCommand = 'visits.start';

// A missing receipt may still be in flight. Explicit retries keep the same
// submission ID even if this read returns null.
export function visitSubmissionStatus(
  actor: AuthPayload,
  submissionId: string,
) {
  return db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'visits:start');
      const ref = tenantRef(actor.tenantId)
        .collection('commandReceipts')
        .doc(submissionId.toLowerCase());
      const receipt = (await tx.get(ref)).data();
      return visitSubmissionStatusSchema.parse({
        submissionId,
        visitId:
          receipt?.actorId === actor.sub && receipt.command === startCommand
            ? receipt.result.id
            : null,
      });
    },
    { readOnly: true },
  );
}

export function startVisit(actor: AuthPayload, input: CreateVisitCommand) {
  const { shopId, notes, photo } = input;
  const { tenantId, sub } = actor;
  const tenant = tenantRef(tenantId);
  const visits = tenant.collection('visits');
  const lock = tenant.collection('activeVisits').doc(shopId);
  const id = randomUUID();
  return runCommand(
    actor,
    'visits:start',
    startCommand,
    input,
    async (tx, business) => {
      const { adminId, settings } = business;
      const timeoutMinutes = settings.visitSessionTimeoutMinutes;
      const shop = (await tx.get(shops(tenantId).doc(shopId))).data();
      if (shop?.tenantId !== tenantId || shop.id !== shopId)
        throw new CommandError(404, 'Shop not found');
      if (!isAvailableShop(shop))
        throw new CommandError(409, 'This shop is unavailable for visits');

      // Snapshot trust at capture. Even a later confirmation of this same
      // revision cannot retroactively change the evidence the server evaluated.
      const reference = visibleShop(shop, actor).referenceLocation;
      const current = (await tx.get(lock)).data();
      const prior =
        current && (await tx.get(visits.doc(current.visitId))).data();
      const recipients = await notificationRecipients(tx, business, [adminId]);
      const now = Date.now();
      const startedAt = new Date(now).toISOString();
      if (prior?.sessionStatus === 'active' && prior.expiresAt > startedAt)
        throw new CommandError(409, 'A visit is already active at this Shop');
      const hadLivePhoto = photo.source === 'live_camera';
      if (hadLivePhoto) await attachVisitPhoto(tx, actor, shopId, id, photo);
      const evidence = evaluateVisitEvidence(id, reference, input, startedAt);

      // Expire and acquire under one per-Shop lock.
      if (prior?.sessionStatus === 'active') {
        tx.update(visits.doc(current!.visitId), {
          sessionStatus: 'expired',
          endedAt: prior.expiresAt,
        });
      }
      const created = visitSchema.parse({
        id,
        tenantId,
        salesmanId: sub,
        shopId,
        shopName: shop.name,
        notes: notes ?? null,
        referenceLocationRevisionId: reference.id,
        timeoutMinutes,
        startedAt,
        expiresAt: new Date(now + timeoutMinutes * 60000).toISOString(),
        sessionStatus: 'active',
        endedAt: null,
        reviewStatus: evidence.failureReasons.length
          ? 'review_required'
          : 'pending_completion',
        hadLivePhoto,
        missingPhotoReason: hadLivePhoto ? null : photo.reason,
        readingCount: evidence.readings.length,
        failureReasons: evidence.failureReasons,
      });
      tx.create(visits.doc(id), {
        ...created,
        evidence,
        reference,
        policyVersion: evidence.policyVersion,
        shopNameKey: shop.nameKey,
        readyForReview: false,
        photoId: hadLivePhoto ? photo.mediaId : null,
        resolvedAt: null,
        disputeOpen: false,
        legalHold: false,
      });
      tx.set(lock, { visitId: id });
      notifyUser(tx, recipients, adminId, {
        title: 'Visit started',
        type: 'new_visit',
        relatedEntityId: id,
        message: 'A Salesman checked in at ' + shop.name + '.',
      });
      return created;
    },
    {
      store: ({ id }) => ({ id }),
      async replay(tx, { id }) {
        const stored = (await tx.get(visits.doc(id))).data();
        if (
          stored?.tenantId !== tenantId ||
          stored.salesmanId !== sub ||
          stored.id !== id
        )
          throw new CommandError(404, 'Visit not found');
        return currentVisit(stored);
      },
    },
  );
}

export function forceCloseVisit(
  actor: AuthPayload,
  visitId: string,
  input: VisitForceCloseCommand,
) {
  const tenant = tenantRef(actor.tenantId);
  const ref = tenant.collection('visits').doc(visitId);
  return runCommand(
    actor,
    'visits:force-close',
    'visits:force-close',
    { ...input, visitId },
    async (tx, business) => {
      const visit = (await tx.get(ref)).data();
      if (visit?.tenantId !== actor.tenantId || visit.id !== visitId)
        throw new CommandError(404, 'Visit not found');
      const lock = tenant
        .collection('activeVisits')
        .doc(entityId(visit.shopId));
      const current = await tx.get(lock);
      const recipients = await notificationRecipients(tx, business, [
        visit.salesmanId,
      ]);
      const endedAt = new Date().toISOString();
      if (
        visit.sessionStatus !== 'active' ||
        visit.expiresAt <= endedAt ||
        current.get('visitId') !== visitId
      )
        throw new CommandError(409, 'Visit is no longer active');
      tx.update(ref, {
        sessionStatus: 'force_closed',
        endedAt,
        forceClosedByUserId: actor.sub,
        forceCloseReason: input.reason,
      });
      tx.delete(lock);
      recordVisitEvent(
        tx,
        actor,
        visitId,
        'force_closed',
        endedAt,
        input.reason,
      );
      notifyUser(tx, recipients, visit.salesmanId, {
        type: 'visit_status',
        relatedEntityId: visitId,
        title: 'Visit closed by Admin',
        message:
          'Your session at ' +
          visit.shopName +
          ' was closed. Late work requires review.',
      });
      return visitForceCloseReceiptSchema.parse({ visitId, endedAt });
    },
  );
}

// Both finish paths contend on the same Visit, with or without an Order.
// Read first so the Order transaction can finish its pricing and ledger reads.
export async function prepareVisitCompletion(
  tx: Transaction,
  actor: AuthPayload,
  visitId: string,
  completedAt: string,
  shopId?: string,
) {
  const tenant = tenantRef(actor.tenantId);
  const ref = tenant.collection('visits').doc(entityId(visitId));
  const visit = (await tx.get(ref)).data();
  if (
    visit?.tenantId !== actor.tenantId ||
    visit.id !== visitId ||
    visit.salesmanId !== actor.sub ||
    (shopId && visit.shopId !== shopId)
  )
    throw new CommandError(404, 'Visit not found');
  if (
    visit.orderId ||
    visit.sessionStatus === 'completed' ||
    visit.lateCompletedAt ||
    visit.resolvedAt ||
    !['pending_completion', 'review_required'].includes(visit.reviewStatus)
  )
    throw new CommandError(409, 'Visit has already finished');

  const lock = tenant.collection('activeVisits').doc(entityId(visit.shopId));
  const ownsLock = (await tx.get(lock)).get('visitId') === visitId;
  const active = visit.sessionStatus === 'active';
  const onTime = active && visit.expiresAt > completedAt;
  if (onTime && !ownsLock)
    throw new CommandError(409, 'Visit is no longer active');
  const needsReview = !onTime || visit.reviewStatus !== 'pending_completion';

  return {
    needsReview,
    commit(
      recipients: Awaited<ReturnType<typeof notificationRecipients>>,
      adminId: string,
      orderId?: string,
    ) {
      const receipt = visitCompletionReceiptSchema.parse({
        visitId,
        sessionStatus: onTime
          ? 'completed'
          : active
            ? 'expired'
            : visit.sessionStatus,
        endedAt: onTime
          ? completedAt
          : active
            ? visit.expiresAt
            : visit.endedAt,
        lateCompletedAt: onTime ? null : completedAt,
        reviewStatus: needsReview ? 'review_required' : 'auto_verified',
      });
      const { sessionStatus, endedAt, lateCompletedAt, reviewStatus } = receipt;
      tx.update(ref, {
        sessionStatus,
        endedAt,
        lateCompletedAt,
        reviewStatus,
        readyForReview: needsReview,
        ...(orderId && { orderId }),
        ...(!onTime && {
          failureReasons: [...visit.failureReasons, 'late_completion'],
        }),
        ...(!needsReview &&
          scheduleVisitPurge(tx, actor.tenantId, visitId, completedAt)),
      });
      if (ownsLock) tx.delete(lock);
      if (!onTime)
        recordVisitEvent(tx, actor, visitId, 'late_completion', completedAt);
      if (!needsReview)
        recordVisitEvent(tx, actor, visitId, 'auto_verified', completedAt);
      if (needsReview)
        notifyUser(tx, recipients, adminId, {
          type: 'visit_status',
          relatedEntityId: visitId,
          title: onTime ? 'Visit needs review' : 'Late Visit needs review',
          message: visit.shopName + ' · Check the Visit evidence.',
        });
      return receipt;
    },
  };
}

export function finishVisit(
  actor: AuthPayload,
  visitId: string,
  input: Submission,
) {
  return runCommand(
    actor,
    'visits:complete',
    'visits:complete',
    { ...input, visitId },
    async (tx, tenant) => {
      const recipients = await notificationRecipients(tx, tenant, [
        tenant.adminId,
      ]);
      const visit = await prepareVisitCompletion(
        tx,
        actor,
        visitId,
        new Date().toISOString(),
      );
      return visit.commit(recipients, tenant.adminId);
    },
  );
}
