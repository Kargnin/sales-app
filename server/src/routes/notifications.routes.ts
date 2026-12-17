import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import {
  noticeSchema,
  notificationCountSchema,
  notificationListSchema,
  notificationReadAllInputSchema,
  notificationReadAllSchema,
  notificationQuerySchema,
  successSchema,
  type AuthPayload,
  type Notice,
  type Notification,
} from '@sales-app/shared';
import { entityId } from '../db/schema.js';
import {
  authenticate,
  parseQuery,
  authorize,
  validate,
} from '../middleware/index.js';
import {
  inbox,
  readNotification,
  readNotificationsThrough,
  unread,
} from '../services/notification.service.js';
import { decodeCursor, encodeCursor, inDateRange, readList } from './paging.js';

const router = Router();
router.use(authenticate);

function destinations(
  role: AuthPayload['role'],
): Record<Notice['type'], Notification['destination']> {
  return {
    shop_approval: role === 'admin' ? 'shop_review' : 'shop_detail',
    new_visit: 'visit_review',
    visit_status: role === 'admin' ? 'visit_review' : 'visit_detail',
    new_order: 'order_detail',
    order_status: 'order_detail',
  };
}

const readScope = (actor: AuthPayload) =>
  Buffer.from(
    JSON.stringify([
      'notifications:mark-read',
      actor.tenantId,
      actor.sub,
      actor.role,
    ]),
  );

router.get('/', authorize('notifications:read'), async (req, res) => {
  const actor = req.user!;
  const filters = parseQuery(notificationQuerySchema, req);
  let query = inbox(actor);
  if (filters.isRead !== undefined)
    query = query.where('isRead', '==', filters.isRead === 'true');
  query = inDateRange(query, 'createdAt', filters).select(
    ...Object.keys(noticeSchema.shape),
    'id',
    'isRead',
    'createdAt',
  );
  const target = destinations(actor.role);
  const page = await readList(
    query,
    filters,
    actor,
    'notifications',
    [['createdAt', 'desc']],
    (row) => ({ ...row, destination: target[row.type as Notice['type']] }),
    async (tx) => {
      const count = await tx.get(unread(actor).count());
      const { seconds, nanoseconds } = count.readTime;
      return {
        unreadCount: count.data().count,
        readThrough: encodeCursor(readScope(actor), { seconds, nanoseconds }),
      };
    },
  );
  res.json(notificationListSchema.parse(page));
});

router.get(
  '/unread-count',
  authorize('notifications:read'),
  async (req, res) => {
    const count = await unread(req.user!).count().get();
    res.json(
      notificationCountSchema.parse({ unreadCount: count.data().count }),
    );
  },
);

router.patch(
  '/:id/read',
  authorize('notifications:mark-read'),
  async (req, res) => {
    await readNotification(req.user!, entityId(req.params.id));
    res.json(successSchema.parse({ success: true }));
  },
);

router.patch(
  '/mark-all-read',
  authorize('notifications:mark-read'),
  validate(notificationReadAllInputSchema),
  async (req, res) => {
    const actor = req.user!;
    const { seconds, nanoseconds } = decodeCursor<{
      seconds: number;
      nanoseconds: number;
    }>(readScope(actor), req.body.readThrough);
    const result = await readNotificationsThrough(
      actor,
      new Timestamp(seconds, nanoseconds),
    );
    res.json(notificationReadAllSchema.parse(result));
  },
);

export const notificationsRouter = router;
