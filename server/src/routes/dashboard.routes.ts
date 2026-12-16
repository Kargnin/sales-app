import { dashboardMetricsSchema, hasPermission } from '@sales-app/shared';
import { Router } from 'express';
import { memberships, shops, tenantRef } from '../db/schema.js';
import { authenticate, authorize } from '../middleware/index.js';

const router = Router();
router.use(authenticate);

router.get('/metrics', authorize('dashboard:read'), async (req, res) => {
  const { tenantId, sub, role } = req.user!;
  const tenant = tenantRef(tenantId);
  let orders = tenant.collection('orders').where('cancelledAt', '==', null);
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
  if (!hasPermission(role, 'dashboard:read-all')) {
    orders = orders.where('createdByUserId', '==', sub);
    visits = visits.where('salesmanId', '==', sub);
    pending = pending.where('registeredByUserId', '==', sub);
    salesmen = salesmen.where('id', '==', sub);
  }
  const [active, team, queue, accepted] = await Promise.all([
    orders.select('totalAmount').get(),
    salesmen.count().get(),
    pending.count().get(),
    visits.count().get(),
  ]);
  // Firestore numeric aggregates cannot guarantee exact decimal money.
  const paise = active.docs.reduce(
    (sum, doc) => sum + BigInt(doc.get('totalAmount').replace('.', '')),
    0n,
  );
  res.json(
    dashboardMetricsSchema.parse({
      totalRevenue:
        String(paise / 100n) + '.' + String(paise % 100n).padStart(2, '0'),
      activeSalesmen: team.data().count,
      pendingApprovals: queue.data().count,
      totalVisits: accepted.data().count,
    }),
  );
});

export default router;
