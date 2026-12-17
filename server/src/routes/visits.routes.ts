import { randomUUID } from 'node:crypto';
import { raw, Router } from 'express';
import {
  hasPermission,
  isAvailableShop,
  createVisitCommandSchema,
  MAX_VISIT_PHOTO_BYTES,
  uploadedVisitPhotoSchema,
  visitPhotoUploadSchema,
  visitQuerySchema,
  visitListSchema,
  visitSchema,
  visitReviewCommandSchema,
  type CreateVisitInput,
  type Visit,
} from '@sales-app/shared';
import { runCommand } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import { entityId, shops, tenantRef } from '../db/schema.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import {
  notificationRecipients,
  notifyUser,
} from '../services/notification.service.js';
import {
  attachVisitPhoto,
  cancelVisitPhotoUpload,
  readVisitPhoto,
  uploadVisitPhoto,
} from '../services/visit-photo.service.js';
import { reviewVisit } from '../services/order.service.js';
import { inDateRange, readList } from './paging.js';

const router = Router();
router.use(authenticate);

const uploadQuery = visitPhotoUploadSchema.omit({ mediaId: true });

router.put(
  '/photo-uploads/:mediaId',
  authorize('visits:start'),
  raw({ type: 'image/jpeg', limit: MAX_VISIT_PHOTO_BYTES, inflate: false }),
  async (req, res) => {
    if (!req.is('image/jpeg') || !Buffer.isBuffer(req.body))
      throw new CommandError(415, 'A JPEG camera capture is required');
    const upload = {
      ...parseQuery(uploadQuery, req),
      mediaId: entityId(req.params.mediaId),
    };
    const receipt = await uploadVisitPhoto(req.user!, upload, req.body);
    res.json(uploadedVisitPhotoSchema.parse(receipt));
  },
);

router.delete(
  '/photo-uploads/:mediaId',
  authorize('visits:start'),
  async (req, res) => {
    await cancelVisitPhotoUpload(req.user!, entityId(req.params.mediaId));
    res.sendStatus(204);
  },
);

router.get('/:visitId/photo', authorize('visits:read'), async (req, res) => {
  const jpeg = await readVisitPhoto(req.user!, entityId(req.params.visitId));
  res.type('image/jpeg').send(jpeg);
});

router.get('/', authorize('visits:read'), async (req, res) => {
  const { tenantId, role, sub } = req.user!;
  const filters = parseQuery(visitQuerySchema, req);
  let query = inDateRange(
    tenantRef(tenantId).collection('visits'),
    'startedAt',
    filters,
  );
  const readAll = hasPermission(role, 'visits:read-all');
  if (!readAll && filters.salesmanId && filters.salesmanId !== sub)
    throw new CommandError(403, 'Cannot read another Salesman’s visits');
  const salesmanId = readAll ? filters.salesmanId : sub;
  if (salesmanId) query = query.where('salesmanId', '==', salesmanId);
  if (filters.reviewStatus)
    query = query.where('reviewStatus', '==', filters.reviewStatus);
  if (filters.shopId) query = query.where('shopId', '==', filters.shopId);
  if (filters.shopName) query = query.where('shopName', '==', filters.shopName);
  const now = new Date().toISOString();
  const page = await readList(
    query,
    filters,
    req.user!,
    'visits',
    [['startedAt', 'desc']],
    (visit) => ({
      id: visit.id,
      tenantId,
      shopId: visit.shopId,
      shopName: visit.shopName,
      salesmanId: visit.salesmanId,
      startedAt: visit.startedAt,
      expiresAt: visit.expiresAt,
      sessionStatus:
        visit.sessionStatus === 'active' && visit.expiresAt <= now
          ? 'expired'
          : visit.sessionStatus,
      reviewStatus: visit.reviewStatus,
      notes: visit.notes,
    }),
  );
  res.json(visitListSchema.parse(page));
});

router.post(
  '/',
  authorize('visits:start'),
  validate(createVisitCommandSchema),
  async (req, res) => {
    const actor = req.user!;
    const { shopId, notes, photo }: CreateVisitInput = req.body;
    const { tenantId, sub } = actor;
    const tenant = tenantRef(tenantId);
    const visits = tenant.collection('visits');
    const lock = tenant.collection('activeVisits').doc(shopId);
    const id = randomUUID();
    const visit = await runCommand(
      actor,
      'visits:start',
      'visits.start',
      req.body,
      async (tx, business) => {
        const { adminId, visitTimeoutMinutes } = business;
        const shop = (await tx.get(shops(tenantId).doc(shopId))).data();
        if (shop?.tenantId !== tenantId)
          throw new CommandError(404, 'Shop not found');
        if (!isAvailableShop(shop))
          throw new CommandError(409, 'This shop is unavailable for visits');

        // The per-Shop pointer serializes starts. Expiry and acquiring the next
        // Session commit together so a second Salesman cannot start in between.
        const current = (await tx.get(lock)).data();
        const prior =
          current && (await tx.get(visits.doc(current.visitId))).data();
        const now = Date.now();
        const startedAt = new Date(now).toISOString();
        if (prior?.sessionStatus === 'active' && prior.expiresAt > startedAt)
          throw new CommandError(409, 'A visit is already active at this Shop');
        const recipients = await notificationRecipients(tx, business, [
          adminId,
        ]);
        const hadLivePhoto = photo.source === 'live_camera';
        if (hadLivePhoto) await attachVisitPhoto(tx, actor, shopId, id, photo);
        if (prior?.sessionStatus === 'active') {
          tx.update(visits.doc(current!.visitId), {
            sessionStatus: 'expired',
            endedAt: prior.expiresAt,
          });
        }
        const created: Visit = {
          id,
          tenantId,
          salesmanId: sub,
          shopId,
          shopName: shop.name,
          notes: notes ?? null,
          referenceLocationRevisionId: shop.currentReferenceLocationRevisionId,
          timeoutMinutes: visitTimeoutMinutes,
          startedAt,
          expiresAt: new Date(now + visitTimeoutMinutes * 60000).toISOString(),
          sessionStatus: 'active',
          endedAt: null,
          reviewStatus: 'review_required',
          hadLivePhoto,
          missingPhotoReason: hadLivePhoto ? null : photo.reason,
          readingCount: 0,
          failureReasons: hadLivePhoto
            ? ['missing_readings']
            : ['missing_readings', 'missing_photo'],
        };
        tx.create(visits.doc(id), {
          ...created,
          photoId: hadLivePhoto ? photo.mediaId : null,
          resolvedAt: null,
          disputeOpen: false,
          legalHold: false,
        });
        tx.set(lock, { visitId: id });
        notifyUser(tx, recipients, adminId, {
          title: 'Visit needs review',
          type: 'new_visit',
          relatedEntityId: id,
          message: 'A salesman checked in at ' + shop.name + '.',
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
          // Return only the Visit projection, excluding photo and retention metadata.
          const current = visitSchema.strip().parse(stored);
          if (
            current.sessionStatus === 'active' &&
            current.expiresAt <= new Date().toISOString()
          ) {
            current.sessionStatus = 'expired';
            current.endedAt = current.expiresAt;
          }
          return current;
        },
      },
    );
    res.status(201).json(visitSchema.parse(visit));
  },
);

router.post(
  '/:visitId/review',
  authorize('visits:review'),
  validate(visitReviewCommandSchema),
  async (req, res) => {
    res.json(
      await reviewVisit(req.user!, entityId(req.params.visitId), req.body),
    );
  },
);

export default router;
