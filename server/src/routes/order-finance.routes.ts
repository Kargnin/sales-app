import { Router } from 'express';
import {
  createOrderSchema,
  orderDraftSchema,
  createPaymentBodySchema,
  markAsPaidSchema,
  correctPaymentBodySchema,
  createRefundSchema,
} from '@sales-app/shared';
import { entityId } from '../db/schema.js';
import { authorize, validate } from '../middleware/index.js';
import {
  correctPayment,
  placeOrder,
  previewOrder,
  orderSubmissionStatus,
  recordPayment,
  recordRefund,
} from '../services/order-finance.service.js';

// Mounted after Order authentication and rate limiting.
const router = Router();

router.post(
  '/preview',
  authorize('orders:submit'),
  validate(orderDraftSchema),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await previewOrder(req.user!, req.body));
  },
);

router.get(
  '/submissions/:submissionId',
  authorize('orders:submit'),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(
      await orderSubmissionStatus(req.user!, entityId(req.params.submissionId)),
    );
  },
);

router.post(
  '/',
  authorize('orders:submit'),
  validate(createOrderSchema),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(201).json(await placeOrder(req.user!, req.body));
  },
);

for (const [path, schema] of [
  ['/:id/payments', createPaymentBodySchema],
  ['/:id/mark-paid', markAsPaidSchema],
] as const) {
  router.post(
    path,
    authorize('payments:record'),
    validate(schema),
    async (req, res) => {
      res
        .status(201)
        .json(
          await recordPayment(req.user!, entityId(req.params.id), req.body),
        );
    },
  );
}

router.post(
  '/:id/payments/:paymentId/corrections',
  authorize('payments:correct'),
  validate(correctPaymentBodySchema),
  async (req, res) => {
    res
      .status(201)
      .json(
        await correctPayment(
          req.user!,
          entityId(req.params.id),
          entityId(req.params.paymentId),
          req.body,
        ),
      );
  },
);

router.post(
  '/:id/refunds',
  authorize('refunds:record'),
  validate(createRefundSchema),
  async (req, res) => {
    res
      .status(201)
      .json(await recordRefund(req.user!, entityId(req.params.id), req.body));
  },
);

export default router;
