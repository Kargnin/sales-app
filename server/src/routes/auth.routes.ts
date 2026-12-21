import { Router } from 'express';
import {
  registerBusinessSchema,
  registerSalesmanSchema,
  userSchema,
  verifiedInviteSchema,
  verifyInviteSchema,
} from '@sales-app/shared';
import { identify, rateLimiter, validate } from '../middleware/index.js';
import {
  acceptInvitation,
  registerBusiness,
  verifyInvitation,
} from '../services/membership.service.js';

const router = Router();
router.use(
  rateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message:
      'Too many authentication attempts from this IP, please try again later.',
  }),
);

router.post(
  '/register',
  identify,
  validate(registerBusinessSchema),
  async (req, res) => {
    const user = await registerBusiness(req.identity!, req.body);
    res.status(201).json(userSchema.parse(user));
  },
);

router.post(
  '/verify-invite',
  identify,
  validate(verifyInviteSchema),
  async (req, res) => {
    const invitation = await verifyInvitation(req.identity!, req.body.token);
    res.json(verifiedInviteSchema.parse(invitation));
  },
);

router.post(
  '/register-salesman',
  identify,
  validate(registerSalesmanSchema),
  async (req, res) => {
    const user = await acceptInvitation(req.identity!, req.body);
    res.status(201).json(userSchema.parse(user));
  },
);

export default router;
