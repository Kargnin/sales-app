import { z } from 'zod';
import { moneySchema } from './common.schemas';

// Scope comes from the session. The dashboard has no selectable date range.
export const dashboardQuerySchema = z.object({}).strict();

const count = z.number().int().nonnegative();
export const dashboardMetricsSchema = z
  .object({
    // All-time non-cancelled Order value, independent of collection.
    totalRevenue: moneySchema,
    // Current activated accounts and unarchived Shops awaiting approval.
    activeSalesmen: count,
    pendingApprovals: count,
    // All-time automatic and Admin acceptances, including accepted late work.
    totalVisits: count,
  })
  .strict();
export type DashboardMetrics = z.infer<typeof dashboardMetricsSchema>;
