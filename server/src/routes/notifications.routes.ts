import { Router } from 'express';
import {
  notificationListSchema,
  notificationSchema,
  pageQuerySchema,
  successSchema,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { checkActor, entityId, tenantRef } from '../db/schema.js';
import { authenticate, parseQuery, authorize } from '../middleware/index.js';
import { readList } from './paging.js';

const router = Router();
router.use(authenticate);

router.get('/', authorize('notifications:read'), async (req, res) => {
  const { tenantId, sub } = req.user!;
  const query = tenantRef(tenantId)
    .collection('notifications')
    .where('userId', '==', sub)
    .orderBy('createdAt', 'desc')
    .select(...Object.keys(notificationSchema.shape));
  const page = parseQuery(pageQuerySchema, req);
  res.json(
    notificationListSchema.parse(await readList(query, page, 'notifications')),
  );
});

router.patch(
  '/:id/read',
  authorize('notifications:mark-read'),
  async (req, res) => {
    const actor = req.user!;
    const ref = tenantRef(actor.tenantId)
      .collection('notifications')
      .doc(entityId(req.params.id));
    await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      const notification = (await tx.get(ref)).data();
      if (
        notification?.tenantId === actor.tenantId &&
        notification.userId === actor.sub &&
        !notification.isRead
      )
        tx.update(ref, { isRead: true });
    });
    res.json(successSchema.parse({ success: true }));
  },
);

router.patch(
  '/mark-all-read',
  authorize('notifications:mark-read'),
  async (req, res) => {
    const actor = req.user!;
    const unread = tenantRef(actor.tenantId)
      .collection('notifications')
      .where('userId', '==', actor.sub)
      .where('isRead', '==', false)
      .limit(200);
    let count: number;
    do {
      count = await db.runTransaction(async (tx) => {
        await checkActor(tx, actor);
        const page = await tx.get(unread);
        for (const doc of page.docs) tx.update(doc.ref, { isRead: true });
        return page.size;
      });
    } while (count === 200);
    res.json(successSchema.parse({ success: true }));
  },
);

export const notificationsRouter = router;
