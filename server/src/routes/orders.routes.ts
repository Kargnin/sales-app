import { Router, type Request, type Response } from 'express';
import { CommandError } from '../db/errors.js';
import { entityId, shops } from '../db/schema.js';
import {
  hasPermission,
  canReadShop,
  createOrderSchema,
  createPaymentBodySchema,
  markAsPaidSchema,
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
  orderListItem,
  orderDetail,
  cancelPublicOrder,
  orders,
  placeOrder,
  publicOrder,
  recordPayment,
} from '../services/order.service.js';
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

router.use(authenticate, apiOrderLimiter);

async function listOrders(req: Request, res: Response) {
  const { tenantId, role, sub } = req.user!;
  const filters = parseQuery(orderQuerySchema, req);
  let query = inDateRange(orders(tenantId), 'createdAt', filters);
  if (!hasPermission(role, 'orders:read-all'))
    query = query.where('createdByUserId', '==', sub);
  if (req.params.shopId !== undefined) {
    if (filters.shopId && filters.shopId !== req.params.shopId)
      throw new CommandError(400, 'Conflicting Shop filters');
    filters.shopId = entityId(req.params.shopId);
  }
  if (filters.shopId) {
    const id = filters.shopId;
    const resource = (await shops(tenantId).doc(id).get()).data();
    if (!resource || !canReadShop(req.user!, resource))
      throw new CommandError(404, 'Shop not found');
    query = query.where('shopId', '==', id);
  }
  if (filters.status === 'pending_collection')
    query = query.where('statusKeys', 'array-contains-any', [
      'unpaid',
      'partially_paid',
    ]);
  else if (filters.status)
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
        orderListItem,
      ),
    ),
  );
}

router.get('/', authorize('orders:read'), listOrders);
router.get('/shop/:shopId', authorize('orders:read'), listOrders);
router.get('/:id', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await orderDetail(req.user!, req.params.id));
});

router.post('/', validate(createOrderSchema), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(201).json(await placeOrder(req.user!, req.body));
});

router.post(
  '/:id/payments',
  validate(createPaymentBodySchema),
  async (req, res) => {
    res
      .status(201)
      .json(await recordPayment(req.user!, req.params.id as string, req.body));
  },
);
router.post('/:id/mark-paid', validate(markAsPaidSchema), async (req, res) => {
  res
    .status(201)
    .json(await recordPayment(req.user!, req.params.id as string, req.body));
});

export default router;
