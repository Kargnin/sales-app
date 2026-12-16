import { Router, type Request, type Response } from 'express';
import { CommandError } from '../db/errors.js';
import { entityId, shops } from '../db/schema.js';
import {
  createOrderSchema,
  createPaymentBodySchema,
  markAsPaidSchema,
  cancelOrderSchema,
} from '@sales-app/shared';
import {
  authenticate,
  tenantScope,
  rateLimiter,
  validate,
} from '../middleware/index.js';
import {
  balances,
  cancelPublicOrder,
  orders,
  placeOrder,
  publicOrder,
  recordPayment,
} from '../services/order.service.js';
import { readList } from './paging.js';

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
  res.status(404).json({ error: 'Order not found' });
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
    await cancelPublicOrder(req.body.token);
    res.json({ message: 'Order cancelled successfully' });
  },
);

router.use(authenticate, tenantScope, apiOrderLimiter);

async function listOrders(req: Request, res: Response) {
  const { tenantId, role, sub } = req.user!;
  let query = orders(tenantId).orderBy('createdAt', 'desc');
  if (role !== 'admin') query = query.where('createdByUserId', '==', sub);
  const shop = req.params.shopId ?? req.query.shopId;
  if (shop !== undefined) {
    const id = entityId(shop);
    if (!(await shops(tenantId).doc(id).get()).exists)
      throw new CommandError(404, 'Shop not found');
    query = query.where('shopId', '==', id);
  }
  res.json(
    await readList(query, req, 'orders', ({ items, ...summary }) => ({
      ...summary,
      ...balances(summary),
    })),
  );
}

router.get('/', listOrders);
router.get('/shop/:shopId', listOrders);
router.get('/:id', async (req, res) => {
  const { tenantId, sub, role } = req.user!;
  const ref = orders(tenantId).doc(entityId(req.params.id));
  const order = (await ref.get()).data();
  if (!order) throw new CommandError(404, 'Order not found');
  if (role !== 'admin' && order.createdByUserId !== sub)
    throw new CommandError(403, 'Forbidden: Insufficient permissions');
  const history = await ref
    .collection('payments')
    .orderBy('paymentDate', 'desc')
    .get();
  res.json({
    ...order,
    ...balances(order),
    payments: history.docs.map((payment) => payment.data()),
  });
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
