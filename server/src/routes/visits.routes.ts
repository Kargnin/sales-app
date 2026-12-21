import { raw, Router } from 'express';
import {
  fieldVisitListItemSchema,
  fieldVisitSessionsQuerySchema,
  fieldVisitSessionsSchema,
  hasPermission,
  submissionSchema,
  visitForceCloseCommandSchema,
  createVisitCommandSchema,
  MAX_VISIT_PHOTO_BYTES,
  uploadedVisitPhotoSchema,
  visitPhotoUploadSchema,
  visitQuerySchema,
  visitListSchema,
  visitReviewCommandSchema,
} from '@sales-app/shared';
import { CommandError } from '../db/errors.js';
import { checkActor, entityId, tenantRef } from '../db/schema.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import { memberNames } from '../services/membership.service.js';
import {
  adminVisitDetail,
  checkVisitOwner,
  fieldVisitSession,
  shopVisitor,
} from '../services/visit-detail.service.js';
import {
  startVisit,
  forceCloseVisit,
  finishVisit,
  sessionExpired,
  visitSubmissionStatus,
} from '../services/visit-session.service.js';
import {
  cancelVisitPhotoUpload,
  readVisitPhoto,
  uploadVisitPhoto,
} from '../services/visit-photo.service.js';
import { reviewVisit } from '../services/order.service.js';
import { inDateRange, readList, searchPrefix } from './paging.js';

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

router.get('/sessions', authorize('visits:complete'), async (req, res) => {
  const actor = req.user!;
  const filters = parseQuery(fieldVisitSessionsQuerySchema, req);
  const { shopId } = filters;
  // Both finish paths either resolve the Visit or put it in the review queue.
  // Expiry and force-close alone leave it available for a late finish.
  let query = tenantRef(actor.tenantId)
    .collection('visits')
    .where('salesmanId', '==', actor.sub)
    .where('resolvedAt', '==', null)
    .where('readyForReview', '==', false);
  if (shopId) query = query.where('shopId', '==', shopId);
  const serverTime = new Date().toISOString();
  const page = await readList(
    query.select(...fieldVisitListItemSchema.keyof().options),
    filters,
    actor,
    'sessions',
    [['startedAt', 'desc']],
    (visit) => {
      checkVisitOwner(actor, visit);
      return sessionExpired(visit, serverTime)
        ? { ...visit, sessionStatus: 'expired' }
        : visit;
    },
    async (tx) => {
      await checkActor(tx, actor, 'visits:complete');
      return {
        serverTime,
        visitor: shopId
          ? await shopVisitor(tx, actor, shopId, serverTime)
          : null,
      };
    },
  );
  res.json(fieldVisitSessionsSchema.parse(page));
});

router.get(
  '/sessions/:visitId',
  authorize('visits:complete'),
  async (req, res) => {
    res.json(await fieldVisitSession(req.user!, entityId(req.params.visitId)));
  },
);

router.get(
  '/submissions/:submissionId',
  authorize('visits:start'),
  async (req, res) => {
    res.json(
      await visitSubmissionStatus(req.user!, entityId(req.params.submissionId)),
    );
  },
);

router.get('/', authorize('visits:read'), async (req, res) => {
  const { tenantId, role, sub } = req.user!;
  const filters = parseQuery(visitQuerySchema, req);
  let query = inDateRange(
    tenantRef(tenantId).collection('visits'),
    'startedAt',
    filters,
  );
  const readAll = hasPermission(role, 'visits:read-all');
  if (!readAll && filters.queue)
    throw new CommandError(403, 'Only the Admin may review Visits');
  if (!readAll && filters.salesmanId && filters.salesmanId !== sub)
    throw new CommandError(403, 'Cannot read another Salesman’s visits');
  const salesmanId = readAll ? filters.salesmanId : sub;
  if (salesmanId) query = query.where('salesmanId', '==', salesmanId);
  if (filters.queue) query = query.where('readyForReview', '==', true);
  else if (filters.reviewStatus)
    query = query.where('reviewStatus', '==', filters.reviewStatus);
  if (filters.shopId) query = query.where('shopId', '==', filters.shopId);
  if (filters.shopName)
    query = query.where('shopNameKey', '==', filters.shopName.toLowerCase());
  query = searchPrefix(query, 'shopNameKey', filters.search);
  const now = new Date().toISOString();
  let names: Map<string, string>;
  const page = await readList(
    query.select(
      'id',
      'tenantId',
      'shopId',
      'shopName',
      'shopNameKey',
      'salesmanId',
      'startedAt',
      'expiresAt',
      'sessionStatus',
      'reviewStatus',
      'lateCompletedAt',
      'readyForReview',
    ),
    filters,
    req.user!,
    'visits',
    filters.search
      ? [
          ['shopNameKey', 'asc'],
          ['startedAt', 'desc'],
        ]
      : [['startedAt', 'desc']],
    (visit) => ({
      id: visit.id,
      tenantId,
      shopId: visit.shopId,
      shopName: visit.shopName,
      salesmanId: visit.salesmanId,
      startedAt: visit.startedAt,
      expiresAt: visit.expiresAt,
      sessionStatus: sessionExpired(visit, now)
        ? 'expired'
        : visit.sessionStatus,
      reviewStatus: visit.reviewStatus,
      lateCompletedAt: visit.lateCompletedAt ?? null,
      salesmanName: names.get(visit.salesmanId),
      canReview: readAll && visit.readyForReview,
    }),
    async (tx, rows) => {
      const [visits] = await Promise.all([
        rows(),
        checkActor(tx, req.user!, 'visits:read'),
      ]);
      if (visits.some((visit) => visit.tenantId !== tenantId))
        throw new CommandError(404, 'Visit not found');
      if (visits.length)
        names = await memberNames(
          tx,
          tenantId,
          new Set(visits.map((visit) => visit.salesmanId)),
        );
      return {};
    },
  );
  res.json(visitListSchema.parse(page));
});

router.get('/:visitId', authorize('visits:read-all'), async (req, res) => {
  res.json(await adminVisitDetail(req.user!, entityId(req.params.visitId)));
});

router.post(
  '/',
  authorize('visits:start'),
  validate(createVisitCommandSchema),
  async (req, res) => {
    res.status(201).json(await startVisit(req.user!, req.body));
  },
);

router.post(
  '/:visitId/complete',
  authorize('visits:complete'),
  validate(submissionSchema),
  async (req, res) => {
    res.json(
      await finishVisit(req.user!, entityId(req.params.visitId), req.body),
    );
  },
);

router.post(
  '/:visitId/force-close',
  authorize('visits:force-close'),
  validate(visitForceCloseCommandSchema),
  async (req, res) => {
    res.json(
      await forceCloseVisit(req.user!, entityId(req.params.visitId), req.body),
    );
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
