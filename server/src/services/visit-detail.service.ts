import type { DocumentData, Transaction } from 'firebase-admin/firestore';
import {
  adminVisitDetailSchema,
  fieldVisitSessionSchema,
  isAvailableShop,
  visitEvidenceSchema,
  type AuthPayload,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  availableShopLink,
  checkActor,
  entityId,
  shops,
  tenantRef,
} from '../db/schema.js';
import { memberNames } from './membership.service.js';
import { loadOrder, orderListItem } from './order.service.js';
import { linkedPhoto } from './visit-photo.service.js';
import { currentVisit } from './visit-session.service.js';

export function checkVisitOwner(actor: AuthPayload, data: DocumentData) {
  if (data.tenantId !== actor.tenantId || data.salesmanId !== actor.sub)
    throw new CommandError(404, 'Visit not found');
}

export function fieldVisitSession(actor: AuthPayload, visitId: string) {
  return db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'visits:complete');
      const ref = tenantRef(actor.tenantId).collection('visits').doc(visitId);
      const data = (await tx.get(ref)).data();
      if (data?.id !== visitId) throw new CommandError(404, 'Visit not found');
      checkVisitOwner(actor, data);
      const [shopAvailable, linked] = await Promise.all([
        availableShopLink(tx, actor.tenantId, data.shopId),
        data.orderId ? loadOrder(tx, actor.tenantId, data.orderId) : null,
      ]);
      const order = linked?.order;
      if (
        order &&
        (order.visitId !== visitId ||
          order.shopId !== data.shopId ||
          order.createdByUserId !== actor.sub)
      )
        throw new CommandError(404, 'Linked Order not found');
      const serverTime = new Date().toISOString();
      return fieldVisitSessionSchema.parse({
        serverTime,
        shopAvailable,
        order: order
          ? { cancelledAt: order.cancelledAt, activeHolds: order.activeHolds }
          : null,
        visit: {
          ...currentVisit(data, serverTime),
          resolvedAt: data.resolvedAt,
          lateCompletedAt: data.lateCompletedAt ?? null,
          orderId: data.orderId ?? null,
        },
      });
    },
    { readOnly: true },
  );
}

// Resolve the same Shop lock used by Start. A lock may outlive its deadline
// until the next command. Peers only learn the current name and deadline.
export async function shopVisitor(
  tx: Transaction,
  actor: AuthPayload,
  shopId: string,
  serverTime: string,
) {
  const { tenantId, sub } = actor;
  const tenant = tenantRef(tenantId);
  const [doc, lock] = await Promise.all([
    tx.get(shops(tenantId).doc(shopId)),
    tx.get(tenant.collection('activeVisits').doc(shopId)),
  ]);
  const shop = doc.data();
  if (
    shop?.tenantId !== tenantId ||
    shop.id !== shopId ||
    !isAvailableShop(shop)
  )
    throw new CommandError(404, 'Shop not found');
  if (!lock.exists) return null;
  const visitId = entityId(lock.get('visitId'));
  const visit = (await tx.get(tenant.collection('visits').doc(visitId))).data();
  if (
    visit?.tenantId !== tenantId ||
    visit.id !== visitId ||
    visit.shopId !== shopId
  )
    throw new CommandError(404, 'Visit not found');
  if (
    visit.salesmanId === sub ||
    visit.sessionStatus !== 'active' ||
    visit.expiresAt <= serverTime
  )
    return null;
  const names = await memberNames(tx, tenantId, new Set([visit.salesmanId]));
  return {
    salesmanName: names.get(visit.salesmanId),
    expiresAt: visit.expiresAt,
  };
}

export function adminVisitDetail(actor: AuthPayload, visitId: string) {
  const { tenantId } = actor;
  return db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'visits:read-all');
      const detail = await linkedPhoto(tx, tenantId, visitId);
      if (!detail) throw new CommandError(404, 'Visit not found');
      const { visit, linked } = detail;
      const current = currentVisit(visit);
      const [names, linkedOrder] = await Promise.all([
        memberNames(tx, tenantId, new Set([current.salesmanId])),
        visit.orderId ? loadOrder(tx, tenantId, visit.orderId) : null,
      ]);
      // Once purge has claimed the evidence it must stay unavailable, including
      // during an object-store retry. Keep the operational outcome visible.
      const hidden =
        visit.evidenceState === 'purging' || !!visit.evidencePurgedAt;
      const evidence = hidden
        ? null
        : visitEvidenceSchema.parse(visit.evidence);
      const photo = evidence?.photo;
      return adminVisitDetailSchema.parse({
        ...current,
        salesmanName: names.get(current.salesmanId),
        canReview: visit.readyForReview,
        canForceClose: current.sessionStatus === 'active',
        reference: hidden ? null : visit.reference,
        evidence: evidence && {
          ...evidence,
          photo:
            photo?.source === 'live_camera'
              ? { source: photo.source, capturedAt: photo.capturedAt }
              : photo,
        },
        policyVersion: visit.policyVersion,
        photoDimensions:
          !hidden && linked?.photo.state === 'attached'
            ? { width: linked.photo.width, height: linked.photo.height }
            : null,
        order: linkedOrder && orderListItem(linkedOrder.order),
        resolvedAt: visit.resolvedAt,
        reviewedByUserId: visit.reviewedByUserId ?? null,
        reviewReason: visit.reviewReason ?? null,
        forceClosedByUserId: visit.forceClosedByUserId ?? null,
        forceCloseReason: visit.forceCloseReason ?? null,
        lateCompletedAt: visit.lateCompletedAt ?? null,
        evidencePurgedAt: visit.evidencePurgedAt ?? null,
      });
    },
    { readOnly: true },
  );
}
