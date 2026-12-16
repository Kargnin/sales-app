import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { createEmployeeSchema } from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  entityId,
  membershipRef,
  memberships,
  tenantRef,
} from '../db/schema.js';
import {
  authenticate,
  authorize,
  tenantScope,
  fieldGuard,
  validate,
} from '../middleware/index.js';
import { config } from '../config.js';
import { profile, registerMembership } from '../services/membership.service.js';

const router = Router();
router.use(authenticate, tenantScope);

router.get('/me', async (req, res) => {
  const { sub, tenantId } = req.user!;
  const [member, tenant] = await Promise.all([
    membershipRef(sub).get(),
    tenantRef(tenantId).get(),
  ]);
  const user = member.data();
  if (user?.tenantId !== tenantId)
    throw new CommandError(404, 'User not found');
  res.json({ ...profile(user), tenantName: tenant.data()!.name });
});

const phone = z.string().trim().min(10).max(20).nullable().optional();
router.patch(
  '/me',
  validate(
    z
      .object({
        phone,
        currentPassword: z.string().optional(),
        newPassword: z.string().min(8).max(128).optional(),
      })
      .strict(),
  ),
  async (req, res) => {
    const actor = req.user!;
    const { phone, currentPassword, newPassword } = req.body;
    const ref = membershipRef(actor.sub);
    const user = (await ref.get()).data()!;
    const updates: Partial<typeof user> = {};
    if (phone !== undefined) updates.phone = phone;
    if (newPassword) {
      if (
        !currentPassword ||
        !(await bcrypt.compare(currentPassword, user.passwordHash))
      )
        throw new CommandError(400, 'Incorrect current password');
      updates.passwordHash = await bcrypt.hash(newPassword, 10);
      updates.tokenVersion = user.tokenVersion + 1;
    }
    if (!Object.keys(updates).length)
      throw new CommandError(400, 'No update fields provided');
    const tenant = await db.runTransaction(async (tx) => {
      const tenant = await checkActor(tx, actor);
      tx.update(ref, updates);
      return tenant;
    });
    res.json({ ...profile({ ...user, ...updates }), tenantName: tenant.name });
  },
);

router.use(authorize('admin'));
router.post(
  '/',
  fieldGuard({ admin: { reject: ['id', 'tenantId'] } }),
  validate(createEmployeeSchema),
  async (req, res) => {
    const actor = req.user!;
    const { user } = await registerMembership(req.body, {
      tenantId: actor.tenantId,
      actor,
    });
    res.status(201).json(profile(user));
  },
);

router.get('/', async (req, res) => {
  const users = await memberships
    .where('tenantId', '==', req.user!.tenantId)
    .limit(100)
    .get();
  res.json(users.docs.map((doc) => profile(doc.data())));
});

router.patch(
  '/:id',
  validate(
    z
      .object({
        status: z.enum(['active', 'inactive']).optional(),
        phone,
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0),
  ),
  async (req, res) => {
    const actor = req.user!;
    const ref = membershipRef(entityId(req.params.id));
    const employee = await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      const current = (await tx.get(ref)).data();
      if (current?.tenantId !== actor.tenantId)
        throw new CommandError(404, 'Employee not found in this tenant');
      if (current.role === 'admin')
        throw new CommandError(
          400,
          'Administrators cannot deactivate their own accounts',
        );
      const updates = { ...req.body };
      if (updates.status === 'inactive' && current.status === 'active')
        updates.tokenVersion = current.tokenVersion + 1;
      tx.update(ref, updates);
      return profile({ ...current, ...updates });
    });
    res.json(employee);
  },
);

router.post('/generate-invite', async (req, res) => {
  const inviteToken = jwt.sign(
    { tenantId: req.user!.tenantId, role: 'salesman', action: 'invite' },
    config.JWT_SECRET,
    { expiresIn: '7d' },
  );
  res.json({ inviteToken });
});

export default router;
