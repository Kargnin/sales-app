import { Router, type Request, type Response } from 'express';
import { CommandError } from '../db/errors.js';
import { checkActor, entityId, shops } from '../db/schema.js';
import {
  hasPermission,
  isTeamRefundFilter,
  canReadOrder,
  canReadShop,
  orderTransitionSchemas,
  orderTransitionActionSchema,
  cancelOrderSchema,
  orderListSchema,
  orderQuerySchema,
  successSchema,
} from '@sales-app/shared';
import {
  authenticate,
  authorize,
  rateLimiter,
  parseQuery,
  validate,
} from '../middleware/index.js';
import {
  visibleOrderItem,
  orderDetail,
  orderSummary,
  cancelPublicOrder,
  orders,
  changeOrder,
  publicOrder,
  requestPublicCancellation,
} from '../services/order.service.js';
import { transitionPermission } from '../services/order-policy.js';
import financeRouter from './order-finance.routes.js';
import signingRouter from './order-signing.routes.js';
import { inDateRange, readList, searchPrefix } from './paging.js';

const router = Router();
const publicOrderLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many public order requests. Please try again later.',
});
const apiOrderLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 200,
  message: 'Too many order requests. Please try again later.',
});

router.get('/public', publicOrderLimiter, (_req, res) => {
  throw new CommandError(404, 'Order not found');
});

router.get('/public/:token', publicOrderLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await publicOrder(req.params.token as string));
});

router.post(
  '/public/cancel',
  publicOrderLimiter,
  validate(cancelOrderSchema),
  async (req, res) => {
    res.json(successSchema.parse(await cancelPublicOrder(req.body)));
  },
);

router.post(
  '/public/request-cancellation',
  publicOrderLimiter,
  validate(cancelOrderSchema),
  async (req, res) => {
    res.json(successSchema.parse(await requestPublicCancellation(req.body)));
  },
);

router.use(authenticate, apiOrderLimiter);
router.use(financeRouter);
router.use(signingRouter);

async function listOrders(req: Request, res: Response) {
  const { tenantId, role, sub } = req.user!;
  const filters = parseQuery(orderQuerySchema, req);
  let query = inDateRange(orders(tenantId), 'createdAt', filters);
  if (
    !hasPermission(role, 'orders:read-all') &&
    !isTeamRefundFilter(filters.status)
  )
    query = query.where('createdByUserId', '==', sub);
  if (req.params.shopId !== undefined) {
    if (filters.shopId && filters.shopId !== req.params.shopId)
      throw new CommandError(400, 'Conflicting Shop filters');
    filters.shopId = entityId(req.params.shopId);
  }
  if (filters.shopId) query = query.where('shopId', '==', filters.shopId);
  if (filters.status)
    query = query.where('statusKeys', 'array-contains', filters.status);
  query = searchPrefix(query, 'shopNameKey', filters.search);
  res.json(
    orderListSchema.parse(
      await readList(
        query,
        filters,
        req.user!,
        'orders',
        filters.search
          ? [
              ['shopNameKey', 'asc'],
              ['createdAt', 'desc'],
            ]
          : [['createdAt', 'desc']],
        (order) => {
          if (!canReadOrder(req.user!, order))
            throw new CommandError(403, 'Cannot read this Order');
          return visibleOrderItem(req.user!, order);
        },
        async (tx) => {
          await checkActor(tx, req.user!, 'orders:read');
          if (!filters.shopId) return {};
          const ref = shops(tenantId).doc(filters.shopId);
          const resource = (await tx.get(ref)).data();
          // Filtering archived snapshots grants no access to the Shop itself.
          if (
            resource?.tenantId !== tenantId ||
            resource.id !== ref.id ||
            (!canReadShop(req.user!, resource) &&
              resource.approvalStatus !== 'approved')
          )
            throw new CommandError(404, 'Shop not found');
          return {};
        },
      ),
    ),
  );
}

router.get('/', authorize('orders:read'), listOrders);
router.get('/shop/:shopId', authorize('orders:read'), listOrders);
router.get('/:id/summary', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await orderSummary(req.user!, req.params.id));
});
router.get('/:id', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await orderDetail(req.user!, req.params.id));
});

for (const action of orderTransitionActionSchema.options) {
  router.post(
    '/:id/' + action,
    authorize(transitionPermission(action)),
    validate(orderTransitionSchemas[action]),
    async (req, res) => {
      res.json(
        await changeOrder(req.user!, entityId(req.params.id), {
          ...req.body,
          action,
        }),
      );
    },
  );
}

export default router;
