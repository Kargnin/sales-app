import { dashboardMetricsSchema, hasPermission } from '@sales-app/shared';
import { Router } from 'express';
import { memberships, shops, tenantRef } from '../db/schema.js';
import { authenticate, authorize } from '../middleware/index.js';
import { revenueRef } from '../services/order.service.js';

const router = Router();
router.use(authenticate);

router.get('/metrics', authorize('dashboard:read'), async (req, res) => {
  const { tenantId, sub, role } = req.user!;
  const tenant = tenantRef(tenantId);
  const readAll = hasPermission(role, 'dashboard:read-all');
  let visits = tenant
    .collection('visits')
    .where('reviewStatus', 'in', ['auto_verified', 'admin_accepted']);
  let pending = shops(tenantId)
    .where('archivedAt', '==', null)
    .where('approvalStatus', '==', 'pending_approval');
  let salesmen = memberships
    .where('tenantId', '==', tenantId)
    .where('role', '==', 'salesman')
    .where('status', '==', 'active')
    .where('pendingActivation', '==', false);
  if (!readAll) {
    visits = visits.where('salesmanId', '==', sub);
    pending = pending.where('registeredByUserId', '==', sub);
    salesmen = salesmen.where('id', '==', sub);
  }
  const [revenue, team, queue, accepted] = await Promise.all([
    revenueRef(tenantId, readAll ? undefined : sub).get(),
    salesmen.count().get(),
    pending.count().get(),
    visits.count().get(),
  ]);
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
