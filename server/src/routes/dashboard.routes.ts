import {
  dashboardMetricsSchema,
  dashboardQuerySchema,
  hasPermission,
} from '@sales-app/shared';
import { Router } from 'express';
import { db } from '../db/connection.js';
import { checkActor, shops, tenantRef } from '../db/schema.js';
import { authenticate, authorize, parseQuery } from '../middleware/index.js';
import { teamMembers } from '../services/membership.service.js';
import { revenueRef } from '../services/order.service.js';

const router = Router();
router.use(authenticate);

router.get('/metrics', authorize('dashboard:read'), async (req, res) => {
  parseQuery(dashboardQuerySchema, req);
  const actor = req.user!;
  const { tenantId, sub, role } = actor;
  const tenant = tenantRef(tenantId);
  const readAll = hasPermission(role, 'dashboard:read-all');
  let visits = tenant
    .collection('visits')
    .where('reviewStatus', 'in', ['auto_verified', 'admin_accepted']);
  let pending = shops(tenantId)
    .where('archivedAt', '==', null)
    .where('approvalStatus', '==', 'pending_approval');
  let salesmen = teamMembers(tenantId, 'active');
  if (!readAll) {
    visits = visits.where('salesmanId', '==', sub);
    pending = pending.where('registeredByUserId', '==', sub);
    salesmen = salesmen.where('id', '==', sub);
  }
  // A single submission can change both Order value and accepted Visits.
  // Read all four metrics and access rights from the same snapshot.
  const [revenue, team, queue, accepted] = await db.runTransaction(
    (tx) =>
      Promise.all([
        tx.get(revenueRef(tenantId, readAll ? undefined : sub)),
        tx.get(salesmen.count()),
        tx.get(pending.count()),
        tx.get(visits.count()),
        checkActor(tx, actor, 'dashboard:read'),
      ]),
    { readOnly: true },
  );
  res.json(
    dashboardMetricsSchema.parse({
      totalRevenue: revenue.exists ? revenue.get('total') : '0.00',
      activeSalesmen: team.data().count,
      pendingApprovals: queue.data().count,
      totalVisits: accepted.data().count,
    }),
  );
});

export default router;
