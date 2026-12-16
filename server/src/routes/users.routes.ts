import { Router } from 'express';
import {
  createEmployeeSchema,
  generateInviteSchema,
  inviteResponseSchema,
  manageInviteSchema,
  pageQuerySchema,
  salesmanSchema,
  successSchema,
  teamSchema,
  updateEmployeeSchema,
  updateProfileSchema,
  userSchema,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import {
  checkActor,
  entityId,
  membershipRef,
  memberships,
} from '../db/schema.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import { readList } from './paging.js';
import {
  createSalesman,
  issueInvitation,
  listInvitations,
  profile,
  revokeInvitation,
  salesmanProfile,
  updateSalesman,
} from '../services/membership.service.js';

const router = Router();
router.use(authenticate);

router.get('/me', authorize('profile:read'), async (req, res) => {
  const actor = req.user!;
  const user = await db.runTransaction(
    async (tx) => {
      const tenant = await checkActor(tx, actor, 'profile:read');
      const member = (await tx.get(membershipRef(actor.sub))).data()!;
      return { ...profile(member), tenantName: tenant.name };
    },
    { readOnly: true },
  );
  res.json(userSchema.parse(user));
});

router.patch(
  '/me',
  authorize('profile:edit'),
  validate(updateProfileSchema),
  async (req, res) => {
    const actor = req.user!;
    const { phone } = req.body;
    const user = await db.runTransaction(async (tx) => {
      const tenant = await checkActor(tx, actor, 'profile:edit');
      const ref = membershipRef(actor.sub);
      const member = (await tx.get(ref)).data()!;
      tx.update(ref, { phone });
      return { ...profile(member), phone, tenantName: tenant.name };
    });
    res.json(userSchema.parse(user));
  },
);

router.post(
  '/',
  authorize('team:create'),
  validate(createEmployeeSchema),
  async (req, res) => {
    const employee = await createSalesman(req.user!, req.body);
    res.status(201).json(salesmanSchema.parse(employee));
  },
);

router.get('/', authorize('team:read'), async (req, res) => {
  const { sub, tenantId } = req.user!;
  const page = parseQuery(pageQuerySchema, req);
  const salesmen = memberships
    .where('tenantId', '==', tenantId)
    .where('role', '==', 'salesman');
  const [admin, members, invitations] = await Promise.all([
    membershipRef(sub).get(),
    readList(salesmen, page, 'salesmen', salesmanProfile),
    listInvitations(tenantId),
  ]);
  res.json(
    teamSchema.parse({
      admin: profile(admin.data()!),
      ...members,
      invitations,
    }),
  );
});

router.patch(
  '/:id',
  authorize('team:edit'),
  validate(updateEmployeeSchema),
  async (req, res) => {
    const employee = await updateSalesman(
      req.user!,
      entityId(req.params.id),
      req.body,
    );
    res.json(salesmanSchema.parse(employee));
  },
);

router.post(
  '/generate-invite',
  authorize('team:invite'),
  validate(generateInviteSchema),
  async (req, res) => {
    const invitation = await issueInvitation(req.user!, {
      email: req.body.email,
    });
    res.json(inviteResponseSchema.parse(invitation));
  },
);

router.post(
  '/invites/:id/resend',
  authorize('team:invite'),
  validate(manageInviteSchema),
  async (req, res) => {
    const invitation = await issueInvitation(req.user!, {
      id: entityId(req.params.id),
    });
    res.json(inviteResponseSchema.parse(invitation));
  },
);

router.post(
  '/invites/:id/revoke',
  authorize('team:invite'),
  validate(manageInviteSchema),
  async (req, res) => {
    await revokeInvitation(req.user!, entityId(req.params.id));
    res.json(successSchema.parse({ success: true }));
  },
);

export default router;
