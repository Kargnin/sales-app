import { z } from 'zod';
import {
  entityIdSchema,
  isoDateSchema,
  listQuery,
  dateFilters,
  validDateRange,
  paginationSchema,
  successSchema,
} from './common.schemas';

export const noticeSchema = z
  .object({
    title: z.string().min(1),
    message: z.string().min(1),
    type: z.enum([
      'shop_approval',
      'new_visit',
      'visit_status',
      'new_order',
      'order_status',
    ]),
    relatedEntityId: entityIdSchema,
  })
  .strict();
export type Notice = z.infer<typeof noticeSchema>;

const inboxRow = noticeSchema.extend({
  id: entityIdSchema,
  isRead: z.boolean(),
  createdAt: isoDateSchema,
});

// Clients resolve these intents against available screens. Neither a URL nor
// an arbitrary route name can be supplied by a notification.
export const notificationSchema = z.discriminatedUnion('type', [
  inboxRow.extend({
    type: z.literal('shop_approval'),
    destination: z.enum(['shop_review', 'shop_detail']),
  }),
  inboxRow.extend({
    type: z.literal('new_visit'),
    destination: z.literal('visit_review'),
  }),
  inboxRow.extend({
    type: z.literal('visit_status'),
    destination: z.enum(['visit_review', 'visit_detail']),
  }),
  inboxRow.extend({
    type: z.enum(['new_order', 'order_status']),
    destination: z.literal('order_detail'),
  }),
]);
export type Notification = z.infer<typeof notificationSchema>;

export const notificationQuerySchema = listQuery({
  ...dateFilters,
  isRead: z.enum(['true', 'false']).optional(),
}).refine(validDateRange, 'Expected from before until');

export const notificationCountSchema = z
  .object({ unreadCount: z.number().int().nonnegative() })
  .strict();

export const notificationReadAllInputSchema = z
  .object({
    readThrough: z
      .string()
      .min(40)
      .max(2048)
      .regex(/^[\w-]+$/),
  })
  .strict();

export const notificationReadAllSchema = successSchema.extend({
  hasMore: z.boolean(),
});

export const notificationListSchema = notificationCountSchema
  .merge(notificationReadAllInputSchema)
  .extend({
    notifications: z.array(notificationSchema).max(100),
    pagination: paginationSchema,
  });
export type NotificationList = z.infer<typeof notificationListSchema>;
