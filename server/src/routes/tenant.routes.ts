import { Router } from 'express';
import {
  cancelClosureSchema,
  requestClosureSchema,
  successSchema,
  tenantClosureSchema,
  tenantSettingsSchema,
  updateTenantSettingsSchema,
} from '@sales-app/shared';
import {
  authenticate,
  authorize,
  identify,
  validate,
} from '../middleware/index.js';
import {
  getTenantSettings,
  updateTenantSettings,
} from '../services/settings.service.js';
import {
  cancelClosure,
  getClosure,
  requestClosure,
} from '../services/identity-erasure.service.js';

const router = Router();
router.get(
  '/settings',
  authenticate,
  authorize('tenant:settings'),
  async (req, res) => {
    res.json(tenantSettingsSchema.parse(await getTenantSettings(req.user!)));
  },
);

router.patch(
  '/settings',
  authenticate,
  authorize('tenant:settings'),
  validate(updateTenantSettingsSchema),
  async (req, res) => {
    const settings = await updateTenantSettings(req.user!, req.body);
    res.json(tenantSettingsSchema.parse(settings));
  },
);

router.use('/closure', identify);

router.get('/closure', async (req, res) => {
  res.json(tenantClosureSchema.parse(await getClosure(req.identity!)));
});

router.post('/closure', validate(requestClosureSchema), async (req, res) => {
  const result = await requestClosure(req.identity!, req.body);
  res.json(tenantClosureSchema.parse(result));
});

router.post(
  '/closure/cancel',
  validate(cancelClosureSchema),
  async (req, res) => {
    const result = await cancelClosure(req.identity!, req.body);
    res.json(successSchema.parse(result));
  },
);

export default router;
