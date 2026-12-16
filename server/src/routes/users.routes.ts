import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  createEmployeeSchema,
  generateInviteSchema,
  inviteResponseSchema,
  pageQuerySchema,
  salesmanSchema,
  teamSchema,
  updateEmployeeSchema,
  updateProfileSchema,
  userSchema,
} from '@sales-app/shared';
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
  parseQuery,
  validate,
} from '../middleware/index.js';
import { readList } from './paging.js';
import { config } from '../config.js';
import { profile, registerMembership } from '../services/membership.service.js';

const router = Router();
router.use(authenticate);

router.get('/me', authorize('profile:read'), async (req, res) => {
  const { sub, tenantId } = req.user!;
  const [member, tenant] = await Promise.all([
    membershipRef(sub).get(),
    tenantRef(tenantId).get(),
  ]);
  const user = member.data();
  if (user?.tenantId !== tenantId)
    throw new CommandError(404, 'User not found');
  res.json(
    userSchema.parse({ ...profile(user), tenantName: tenant.data()!.name }),
  );
});

router.patch(
  '/me',
  authorize('profile:edit'),
  validate(updateProfileSchema),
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
    res.json(
      userSchema.parse({
        ...profile({ ...user, ...updates }),
        tenantName: tenant.name,
      }),
    );
  },
);

router.post(
  '/',
  authorize('team:create'),
  validate(createEmployeeSchema),
  async (req, res) => {
    const { user } = await registerMembership(req.body, { actor: req.user! });
    res.status(201).json(salesmanSchema.parse(profile(user)));
  },
);

router.get('/', authorize('team:read'), async (req, res) => {
  const { sub, tenantId } = req.user!;
  const page = parseQuery(pageQuerySchema, req);
  // Access to this endpoint requires the Tenant's active sole Admin.
  const salesmen = memberships
    .where('tenantId', '==', tenantId)
    .where('role', '==', 'salesman');
  const [admin, members] = await Promise.all([
    membershipRef(sub).get(),
    readList(salesmen, page, 'salesmen', profile),
  ]);
  res.json(teamSchema.parse({ admin: profile(admin.data()!), ...members }));
});

router.patch(
  '/:id',
  authorize('team:edit'),
  validate(updateEmployeeSchema),
  async (req, res) => {
    const actor = req.user!;
    const ref = membershipRef(entityId(req.params.id));
    const employee = await db.runTransaction(async (tx) => {
      await checkActor(tx, actor);
      const current = (await tx.get(ref)).data();
      if (current?.tenantId !== actor.tenantId)
        throw new CommandError(404, 'Employee not found in this tenant');
      if (current.role !== 'salesman' || ref.id === actor.sub)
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
    res.json(salesmanSchema.parse(employee));
  },
);

router.post(
  '/generate-invite',
  authorize('team:invite'),
  validate(generateInviteSchema),
  async (req, res) => {
    const inviteToken = jwt.sign(
      { tenantId: req.user!.tenantId, role: 'salesman', action: 'invite' },
      config.JWT_SECRET,
      { expiresIn: '7d' },
    );
    res.json(inviteResponseSchema.parse({ inviteToken }));
  },
);

export default router;
