import { z } from 'zod';
import { moneySchema } from './common.schemas';

const count = z.number().int().nonnegative();
export const dashboardMetricsSchema = z
  .object({
    totalRevenue: moneySchema,
    activeSalesmen: count,
    pendingApprovals: count,
    totalVisits: count,
  })
  .strict();
export type DashboardMetrics = z.infer<typeof dashboardMetricsSchema>;
