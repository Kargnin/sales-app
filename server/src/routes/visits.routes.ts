import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createVisitSchema } from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import { checkActor, shops, tenantRef } from '../db/schema.js';
import {
  authenticate,
  authorize,
  tenantScope,
  validate,
} from '../middleware/index.js';
import { notifyUser } from '../services/notification.service.js';
import { readList } from './paging.js';

const router = Router();
router.use(authenticate, tenantScope);

router.get('/', async (req, res) => {
  const { tenantId, role, sub } = req.user!;
  let query = tenantRef(tenantId)
    .collection('visits')
    .orderBy('startedAt', 'desc');
  if (role !== 'admin') query = query.where('salesmanId', '==', sub);
  if (typeof req.query.shopId === 'string')
    query = query.where('shopId', '==', req.query.shopId);
  if (typeof req.query.filter_shop === 'string')
    query = query.where('shopName', '==', req.query.filter_shop);
  const now = new Date().toISOString();
  res.json(
    await readList(query, req, 'visits', (visit) => ({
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
    })),
  );
});

router.post(
  '/',
  authorize('salesman'),
  validate(createVisitSchema),
  async (req, res) => {
    const actor = req.user!;
    const { shopId, notes } = req.body;
    const { tenantId, sub } = actor;
    const tenant = tenantRef(tenantId);
    const visits = tenant.collection('visits');
    const lock = tenant.collection('activeVisits').doc(shopId);
    const id = randomUUID();
    const visit = await db.runTransaction(async (tx) => {
      const { adminId, visitTimeoutMinutes } = await checkActor(tx, actor);
      const shop = (await tx.get(shops(tenantId).doc(shopId))).data();
      if (!shop) throw new CommandError(404, 'Shop not found');
      if (shop.archivedAt || shop.approvalStatus !== 'approved')
        throw new CommandError(409, 'This shop is unavailable for visits');

      // The per-Shop pointer serializes starts. Expiry and acquiring the next
      // Session commit together so a second Salesman cannot start in between.
      const current = (await tx.get(lock)).data();
      const prior =
        current && (await tx.get(visits.doc(current.visitId))).data();
      const now = Date.now();
      const startedAt = new Date(now).toISOString();
      if (prior?.sessionStatus === 'active') {
        if (prior.expiresAt > startedAt)
          throw new CommandError(409, 'A visit is already active at this Shop');
        tx.update(visits.doc(current!.visitId), {
          sessionStatus: 'expired',
          endedAt: prior.expiresAt,
        });
      }
      const created = {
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
        hadLivePhoto: false,
        readingCount: 0,
        failureReasons: ['missing_readings', 'missing_photo'],
      };
      tx.create(visits.doc(id), created);
      tx.set(lock, { visitId: id });
      notifyUser(tx, tenantId, adminId, {
        title: 'Visit needs review',
        type: 'new_visit',
        relatedEntityId: id,
        message: 'A salesman checked in at ' + shop.name + '.',
      });
      return created;
    });
    res.status(201).json(visit);
  },
);

export default router;
