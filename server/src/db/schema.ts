import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export type ShopOwner = { name?: string; phone?: string };

export const tenantTierEnum = pgEnum('tenant_tier', ['free', 'premium']);
export const userRoleEnum = pgEnum('user_role', ['admin', 'salesman']);
export const userStatusEnum = pgEnum('user_status', ['active', 'inactive']);
export const shopStatusEnum = pgEnum('shop_status', [
  'approved',
  'pending_approval',
  'rejected',
]);
export const orderSourceEnum = pgEnum('order_source', [
  'salesman',
  'whatsapp',
  'meesho',
  'admin_self',
]);
export const orderStatusEnum = pgEnum('order_status', [
  'pending_approval',
  'confirmed',
  'cancelled',
  'dispatched',
  'delivered',
]);
export const paymentStatusEnum = pgEnum('payment_status', [
  'unpaid',
  'partially_paid',
  'paid',
]);
export const paymentMethodEnum = pgEnum('payment_method', [
  'cash',
  'upi',
  'bank_transfer',
]);
export const notificationTypeEnum = pgEnum('notification_type', [
  'shop_approval',
  'order_status',
  'system',
  'new_order',
  'new_visit',
]);

// ─── Tenants ───────────────────────────────────────────
export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  tier: tenantTierEnum('tier').default('free').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

// ─── Users ─────────────────────────────────────────────
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    username: varchar('username', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 20 }),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    role: userRoleEnum('role').default('salesman').notNull(),
    status: userStatusEnum('status').default('active').notNull(),
    tokenVersion: integer('token_version').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('users_tenant_id_idx').on(table.tenantId),
    uniqueIndex('users_normalized_username_unique_idx').on(
      sql`lower(${table.username})`,
    ),
    uniqueIndex('users_normalized_email_unique_idx')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.email} is not null`),
    uniqueIndex('users_one_active_admin_per_tenant_idx')
      .on(table.tenantId)
      .where(sql`${table.role} = 'admin' and ${table.status} = 'active'`),
  ],
);

// ─── Shops ─────────────────────────────────────────────
export const shops = pgTable(
  'shops',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 255 }).notNull(),
    ownerName: varchar('owner_name', { length: 150 }),
    phone: varchar('phone', { length: 20 }).notNull(),
    address: text('address'),
    imageUrl: varchar('image_url', { length: 500 }),
    additionalOwners: jsonb('additional_owners').$type<ShopOwner[]>(),
    latitude: numeric('latitude', { precision: 10, scale: 8 }),
    longitude: numeric('longitude', { precision: 11, scale: 8 }),
    status: shopStatusEnum('status').default('approved').notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('shops_tenant_status_idx').on(table.tenantId, table.status),
    index('shops_created_by_user_id_idx').on(table.createdByUserId),
    check(
      'shops_latitude_range_check',
      sql`${table.latitude} between -90 and 90`,
    ),
    check(
      'shops_longitude_range_check',
      sql`${table.longitude} between -180 and 180`,
    ),
  ],
);

// ─── Visits ────────────────────────────────────────────
export const visits = pgTable(
  'visits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    salesmanId: uuid('salesman_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    latitude: numeric('latitude', { precision: 10, scale: 8 }),
    longitude: numeric('longitude', { precision: 11, scale: 8 }),
    gpsVerified: boolean('gps_verified').default(false).notNull(),
    photoUrl: varchar('photo_url', { length: 500 }),
    notes: text('notes'),
    visitedAt: timestamp('visited_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('visits_tenant_visited_at_idx').on(table.tenantId, table.visitedAt),
    index('visits_salesman_id_idx').on(table.salesmanId),
    index('visits_shop_id_idx').on(table.shopId),
    check(
      'visits_latitude_range_check',
      sql`${table.latitude} between -90 and 90`,
    ),
    check(
      'visits_longitude_range_check',
      sql`${table.longitude} between -180 and 180`,
    ),
  ],
);

// ─── Products ──────────────────────────────────────────
export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 100 }),
    price: numeric('price', { precision: 10, scale: 2 }).notNull(),
    stockQuantity: integer('stock_quantity').default(0).notNull(),
    imageUrl: varchar('image_url', { length: 500 }),
    category: varchar('category', { length: 100 }),
    description: text('description'),
    unit: varchar('unit', { length: 50 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('products_tenant_name_idx').on(table.tenantId, table.name),
    check('products_price_positive_check', sql`${table.price} > 0`),
    check('products_stock_nonnegative_check', sql`${table.stockQuantity} >= 0`),
  ],
);

// ─── Orders ────────────────────────────────────────────
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'restrict' }),
    salesmanId: uuid('salesman_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    orderSource: orderSourceEnum('order_source').notNull(),
    status: orderStatusEnum('status').default('confirmed').notNull(),
    paymentStatus: paymentStatusEnum('payment_status')
      .default('unpaid')
      .notNull(),
    creditDueDate: date('credit_due_date'),
    cancellationToken: varchar('cancellation_token', { length: 64 }),
    cancellationWindowExpiresAt: timestamp('cancellation_window_expires_at', {
      withTimezone: true,
    }),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 })
      .default('0.00')
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('orders_tenant_created_at_idx').on(table.tenantId, table.createdAt),
    index('orders_tenant_status_idx').on(table.tenantId, table.status),
    index('orders_shop_id_idx').on(table.shopId),
    index('orders_salesman_id_idx').on(table.salesmanId),
    uniqueIndex('orders_cancellation_token_unique_idx')
      .on(table.cancellationToken)
      .where(sql`${table.cancellationToken} is not null`),
    check(
      'orders_total_amount_nonnegative_check',
      sql`${table.totalAmount} >= 0`,
    ),
  ],
);

// ─── Order Items ───────────────────────────────────────
export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [
    index('order_items_order_id_idx').on(table.orderId),
    index('order_items_product_id_idx').on(table.productId),
    check('order_items_quantity_positive_check', sql`${table.quantity} > 0`),
    check('order_items_unit_price_positive_check', sql`${table.unitPrice} > 0`),
    check(
      'order_items_subtotal_nonnegative_check',
      sql`${table.subtotal} >= 0`,
    ),
  ],
);

// ─── Payments ──────────────────────────────────────────
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull(),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    paymentDate: timestamp('payment_date', { withTimezone: true })
      .defaultNow()
      .notNull(),
    notes: text('notes'),
  },
  (table) => [
    index('payments_tenant_payment_date_idx').on(
      table.tenantId,
      table.paymentDate,
    ),
    index('payments_order_id_idx').on(table.orderId),
    check('payments_amount_paid_positive_check', sql`${table.amountPaid} > 0`),
  ],
);

// ─── Audit Logs ─────────────────────────────────────────
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tableName: varchar('table_name', { length: 50 }).notNull(),
    operation: varchar('operation', { length: 20 }).notNull(), // 'INSERT', 'UPDATE', 'DELETE'
    entityId: uuid('entity_id').notNull(),
    oldData: text('old_data'), // JSON string
    newData: text('new_data'), // JSON string
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('audit_logs_entity_idx').on(table.tableName, table.entityId),
    index('audit_logs_created_at_idx').on(table.createdAt),
    check(
      'audit_logs_operation_check',
      sql`${table.operation} in ('INSERT', 'UPDATE', 'DELETE')`,
    ),
  ],
);

// ─── Notifications ──────────────────────────────────────
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: varchar('title', { length: 255 }).notNull(),
    message: text('message').notNull(),
    type: notificationTypeEnum('type').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    relatedEntityId: uuid('related_entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('notifications_tenant_id_idx').on(table.tenantId),
    index('notifications_user_read_created_at_idx').on(
      table.userId,
      table.isRead,
      table.createdAt,
    ),
    index('notifications_related_entity_id_idx').on(table.relatedEntityId),
  ],
);
