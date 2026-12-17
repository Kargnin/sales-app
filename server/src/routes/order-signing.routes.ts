import { Router } from 'express';
import { requestOrderSignatureBodySchema } from '@sales-app/shared';
import { entityId } from '../db/schema.js';
import { validate } from '../middleware/index.js';
import {
  orderSignatureStatus,
  orderSigningLink,
  requestOrderSignature,
} from '../services/order-signing.service.js';

const router = Router();
router.post(
  '/:id/signing',
  validate(requestOrderSignatureBodySchema),
  async (req, res) => {
    res.json(
      await requestOrderSignature(req.user!, {
        ...req.body,
        orderId: entityId(req.params.id),
      }),
    );
  },
);
router.get('/:id/signing', async (req, res) => {
  res.json(await orderSignatureStatus(req.user!, entityId(req.params.id)));
});
router.get('/:id/signing/link', async (req, res) => {
  res.json(await orderSigningLink(req.user!, entityId(req.params.id)));
});
export default router;
