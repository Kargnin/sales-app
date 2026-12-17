import {
  adminVisitDetailSchema,
  visitEvidenceSchema,
  type AuthPayload,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import { checkActor } from '../db/schema.js';
import { memberNames } from './membership.service.js';
import { loadOrder, orderListItem } from './order.service.js';
import { linkedPhoto } from './visit-photo.service.js';
import { currentVisit } from './visit-session.service.js';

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
        notes: hidden ? null : current.notes,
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
        photoAvailable: !hidden && linked?.photo.state === 'attached',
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
