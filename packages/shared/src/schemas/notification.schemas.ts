import { z } from 'zod';
import {
  entityIdSchema,
  isoDateSchema,
  listQuery,
  dateFilters,
  validDateRange,
  paginationSchema,
} from './common.schemas';

export const noticeSchema = z
  .object({
    title: z.string().min(1),
    message: z.string().min(1),
    type: z.enum(['shop_approval', 'new_visit', 'new_order', 'order_status']),
    relatedEntityId: entityIdSchema,
  })
  .strict();
export type Notice = z.infer<typeof noticeSchema>;

export const notificationSchema = noticeSchema.extend({
  id: entityIdSchema,
  isRead: z.boolean(),
  createdAt: isoDateSchema,
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationQuerySchema = listQuery({
  ...dateFilters,
  isRead: z.enum(['true', 'false']).optional(),
}).refine(validDateRange, 'Expected from before until');

export const notificationListSchema = z
  .object({
    notifications: z.array(notificationSchema),
    pagination: paginationSchema,
  })
  .strict();
