import { Router } from 'express';
import {
  accountSecuritySchema,
  createEmployeeCommandSchema,
  generateInviteCommandSchema,
  inviteResponseSchema,
  manageInviteSchema,
  offboardSalesmanSchema,
  teamQuerySchema,
  salesmanSchema,
  submissionSchema,
  successSchema,
  teamSchema,
  updateEmployeeSchema,
  updateProfileSchema,
  userSchema,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { runCommand } from '../db/commands.js';
import {
  checkActor,
  entityId,
  membershipRef,
  tenantRef,
} from '../db/schema.js';
import {
  authenticate,
  authorize,
  parseQuery,
  validate,
} from '../middleware/index.js';
import { readList, searchPrefix } from './paging.js';
import { offboardSalesman } from '../services/identity-erasure.service.js';
import {
  accountSecurity,
  revokeOtherSessions,
} from '../services/settings.service.js';
import {
  createSalesman,
  issueInvitation,
  profile,
  revokeInvitation,
  salesmanProfile,
  teamMembers,
  teamOverview,
  tenantSalesman,
  updateSalesman,
} from '../services/membership.service.js';

const router = Router();
router.use(authenticate);

router.get('/me/security', authorize('profile:read'), async (req, res) => {
  res.json(accountSecuritySchema.parse(await accountSecurity(req.user!)));
});

router.post(
  '/me/revoke-other-sessions',
  authorize('profile:edit'),
  validate(submissionSchema),
  async (req, res) => {
    const result = await revokeOtherSessions(req.user!, req.body);
    res.json(successSchema.parse(result));
  },
);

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
    const ref = membershipRef(actor.sub);
    const user = await runCommand(
      actor,
      'profile:edit',
      'profile.edit',
      req.body,
      async (tx, tenant) => {
        const member = (await tx.get(ref)).data()!;
        tx.update(ref, { phone });
        return { ...profile(member), phone, tenantName: tenant.name };
      },
      {
        store: () => ({ id: actor.sub }),
        async replay(tx) {
          const member = (await tx.get(ref)).data()!;
          const tenant = (await tx.get(tenantRef(actor.tenantId))).data()!;
          return { ...profile(member), tenantName: tenant.name };
        },
      },
    );
    res.json(userSchema.parse(user));
  },
);

router.post(
  '/',
  authorize('team:create'),
  validate(createEmployeeCommandSchema),
  async (req, res) => {
    const employee = await createSalesman(req.user!, req.body);
    res.status(201).json(salesmanSchema.parse(employee));
  },
);

router.get('/', authorize('team:read'), async (req, res) => {
  const actor = req.user!;
  const filters = parseQuery(teamQuerySchema, req);
  const salesmen = teamMembers(actor.tenantId, filters.status);
  const page = await readList(
    searchPrefix(salesmen, 'username', filters.search),
    filters,
    actor,
    'salesmen',
    [['username', 'asc']],
    salesmanProfile,
    (tx) => teamOverview(tx, actor),
  );
  res.json(teamSchema.parse(page));
});

router.get('/:id', authorize('team:read'), async (req, res) => {
  const actor = req.user!;
  const id = entityId(req.params.id);
  const member = await db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'team:read');
      return tenantSalesman(tx, actor, id);
    },
    { readOnly: true },
  );
  res.json(salesmanSchema.parse(salesmanProfile(member)));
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
  '/:id/offboard',
  authorize('team:offboard'),
  validate(offboardSalesmanSchema),
  async (req, res) => {
    const result = await offboardSalesman(
      req.user!,
      entityId(req.params.id),
      req.body,
    );
    res.json(successSchema.parse(result));
  },
);

router.post(
  '/generate-invite',
  authorize('team:invite'),
  validate(generateInviteCommandSchema),
  async (req, res) => {
    const invitation = await issueInvitation(req.user!, req.body);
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
      submissionId: req.body.submissionId,
    });
    res.json(inviteResponseSchema.parse(invitation));
  },
);

router.post(
  '/invites/:id/revoke',
  authorize('team:invite'),
  validate(manageInviteSchema),
  async (req, res) => {
    const result = await revokeInvitation(
      req.user!,
      entityId(req.params.id),
      req.body,
    );
    res.json(successSchema.parse(result));
  },
);

export default router;
