import { createHash, createHmac, randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  Transaction,
} from 'firebase-admin/firestore';
import type {
  AuthPayload,
  CancelOrderInput,
  Order,
  OrderHistoryEntry,
  OrderListItem,
  OrderTransitionCommand,
  VisitReviewCommand,
} from '@sales-app/shared';
import {
  orderTransitionReceiptSchema,
  orderHistoryEntrySchema,
  visitReviewReceiptSchema,
  canReadOrder,
  canShareOrder,
  hasPermission,
  adminOrderDetailSchema,
  salesmanOrderDetailSchema,
  orderSummarySchema,
  paymentSchema,
  refundSchema,
  paymentCorrectionSchema,
} from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { runCommand, submitOnce } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import {
  availableShopLink,
  checkActor,
  entityId,
  tenantRef,
  type Tenant,
} from '../db/schema.js';
import { notificationRecipients, notifyUser } from './notification.service.js';
import { memberNames } from './membership.service.js';
import { updateVisitRetention } from './visit-photo.service.js';
import { recordVisitEvent } from './visit-events.js';
import {
  allowedOrderActions,
  advanceStage,
  retailerCancellationAction,
  transitionPermission,
} from './order-policy.js';

export type StoredOrder = Omit<
  Order,
  'paymentStatus' | 'outstandingAmount' | 'refundStatus' | 'refundDue'
> & {
  tenantId: string;
  submissionId: string;
  fulfilmentVersion: number;
  fulfilmentStartedAt: string | null;
  dispatchedAt: string | null;
};

export const orders = (tenantId: string) =>
  tenantRef(tenantId).collection('orders') as CollectionReference<
    StoredOrder & ReturnType<typeof orderIndex>
  >;

// Only the digest is persisted. The server can reproduce the same link for a
// permitted re-share without persisting a bearer token in any document.
export function linkToken(tenantId: string, orderId: string) {
  return createHmac('sha256', config.ORDER_LINK_SECRET)
    .update(tenantId + '/' + orderId)
    .digest('base64url');
}

export function shareUrl(token: string) {
  return config.PUBLIC_APP_ORIGIN + '/order#' + token;
}

export function linkRef(token: string) {
  return db
    .collection('orderLinks')
    .doc(createHash('sha256').update(token).digest('hex'));
}

// All price, ledger and balance fields are exact canonical INR decimal strings.
export function paise(decimal: string) {
  if (!/^(0|[1-9]\d*)\.\d{2}$/.test(decimal))
    throw new CommandError(400, 'Invalid amount');
  return BigInt(decimal.replace('.', ''));
}

export const rupees = (amount: bigint) =>
  String(amount / 100n) + '.' + String(amount % 100n).padStart(2, '0');

const tenantRevenue = 'tenant';

export function revenueRef(tenantId: string, creatorId = tenantRevenue) {
  return tenantRef(tenantId).collection('revenue').doc(creatorId);
}

// Group exact paise by Tenant and Creator before the first write. Several
// Orders in the same cancellation may contribute to the same balance.
export async function adjustRevenue(
  tx: Transaction,
  tenantId: string,
  batch: StoredOrder[],
  action: 'add' | 'remove',
) {
  const deltas = new Map<string, bigint>();
  for (const { createdByUserId, totalAmount } of batch) {
    const delta = paise(totalAmount) * (action === 'add' ? 1n : -1n);
    for (const id of [tenantRevenue, createdByUserId])
      deltas.set(id, (deltas.get(id) ?? 0n) + delta);
  }
  const totals = await tx.getAll(
    ...Array.from(deltas.keys(), (id) => revenueRef(tenantId, id)),
  );
  for (const doc of totals) {
    const next =
      (doc.exists ? paise(doc.get('total')) : 0n) + deltas.get(doc.id)!;
    if (next < 0n) throw new Error('Invalid revenue balance');
    tx.set(doc.ref, { total: rupees(next) });
  }
}

export function balances(order: StoredOrder) {
  const paid = paise(order.paidAmount);
  const refunded = paise(order.refundedAmount);
  const remaining = paise(order.totalAmount) - paid;
  return {
    id: order.id,
    totalAmount: order.totalAmount,
    paidAmount: order.paidAmount,
    outstandingAmount: order.cancelledAt ? '0.00' : rupees(remaining),
    paymentStatus:
      paid === 0n ? 'unpaid' : remaining === 0n ? 'paid' : 'partially_paid',
    cancelledAt: order.cancelledAt,
    refundStatus: !order.cancelledAt
      ? null
      : paid === 0n
        ? 'not_required'
        : refunded === 0n
          ? 'due'
          : refunded === paid
            ? 'refunded'
            : 'partially_refunded',
    refundedAmount: order.refundedAmount,
    refundDue: order.cancelledAt ? rupees(paid - refunded) : '0.00',
    updatedAt: order.updatedAt,
  } as const;
}

// A single status selector across payment, refund and fulfilment needs only
// one composite index per search/scope, regardless of the selected status.
export function orderIndex(order: StoredOrder) {
  const { paymentStatus, refundStatus, outstandingAmount } = balances(order);
  // Cancellation preserves the collection history but ends collection.
  const collectible = paymentStatus !== 'paid' && outstandingAmount !== '0.00';
  return {
    shopNameKey: order.shopName.toLowerCase(),
    statusKeys: [
      order.fulfilmentStage,
      paymentStatus,
      ...(collectible ? ['pending_collection'] : []),
      ...(order.cancelledAt ? ['cancelled'] : order.activeHolds),
      ...(refundStatus ? [refundStatus] : []),
    ],
  };
}

export function orderListItem(order: StoredOrder): OrderListItem {
  return {
    ...balances(order),
    shopId: order.shopId,
    shopName: order.shopName,
    createdByUserId: order.createdByUserId,
    intakeMethod: order.intakeMethod,
    visitId: order.visitId,
    activeHolds: order.activeHolds,
    cancellationRequest: order.cancellationRequest,
    createdAt: order.createdAt,
    version: order.version,
    fulfilmentStage: order.fulfilmentStage,
    cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
  };
}

// Refund access covers a Cancelled Order's commercial and financial facts.
// The originating Visit and its review history stay with the Admin and Creator.
function canSeeHistory(actor: AuthPayload, order: StoredOrder) {
  return (
    hasPermission(actor.role, 'orders:read-all') ||
    order.createdByUserId === actor.sub
  );
}

export function visibleOrderItem(actor: AuthPayload, order: StoredOrder) {
  const item = orderListItem(order);
  return canSeeHistory(actor, order)
    ? item
    : { ...item, visitId: null, activeHolds: [] };
}

export function audit(
  tx: Transaction,
  order: StoredOrder,
  eventType:
    | OrderHistoryEntry['eventType']
    | 'payment_recorded'
    | 'payment_corrected'
    | 'refund_recorded',
  actorUserId: string | null,
  reason: string | null = null,
  supersedesVersion: number | null = null,
) {
  const id = randomUUID();
  tx.create(tenantRef(order.tenantId).collection('auditLogs').doc(id), {
    id,
    tenantId: order.tenantId,
    actorUserId,
    entityType: 'order',
    entityId: order.id,
    eventType,
    reason,
    supersedesVersion,
    version: order.version,
    fulfilmentStage: order.fulfilmentStage,
    activeHolds: order.activeHolds,
    ...(actorUserId === null && {
      orderLinkId: linkRef(linkToken(order.tenantId, order.id)).id,
    }),
    createdAt: order.updatedAt,
  });
}

export function checkVersion(order: StoredOrder, expectedVersion: number) {
  if (order.version !== expectedVersion)
    throw new CommandError(409, 'Order changed. Refresh and try again.');
}

export async function loadOrder(
  tx: Transaction,
  tenantId: string,
  orderId: string,
) {
  const ref = orders(tenantId).doc(entityId(orderId));
  const order = (await tx.get(ref)).data();
  if (order?.tenantId !== tenantId || order.id !== ref.id)
    throw new CommandError(404, 'Order not found');
  return { ref, order };
}

// Load the persisted Creator and Tenant in the command transaction. In
// particular, a signing request must never rely on a prior detail response.
export async function orderForAction(
  tx: Transaction,
  actor: AuthPayload,
  orderId: string,
  action:
    | 'orders:read'
    | 'orders:share'
    | 'orders:request-signature'
    | 'payments:record'
    | 'payments:correct'
    | 'refunds:record',
) {
  await checkActor(tx, actor, action);
  const { ref, order } = await loadOrder(tx, actor.tenantId, orderId);
  if (
    (action === 'orders:read' && !canReadOrder(actor, order)) ||
    ((action === 'orders:share' || action === 'orders:request-signature') &&
      !canShareOrder(actor, order, action))
  )
    throw new CommandError(403, 'Forbidden: Insufficient permissions');
  return { ref, order };
}

export async function activeLink(tx: Transaction, token: string) {
  const link = (await tx.get(linkRef(token))).data();
  return link &&
    !link.revokedAt &&
    link.expiresAt > new Date().toISOString() &&
    linkToken(link.tenantId, link.orderId) === token
    ? link
    : null;
}

async function linkedVisit(tx: Transaction, order: StoredOrder) {
  if (!order.visitId) return null;
  const visit = (
    await tx.get(
      tenantRef(order.tenantId).collection('visits').doc(order.visitId),
    )
  ).data();
  if (
    visit?.tenantId !== order.tenantId ||
    visit.id !== order.visitId ||
    visit.orderId !== order.id ||
    visit.shopId !== order.shopId ||
    visit.salesmanId !== order.createdByUserId
  )
    throw new CommandError(404, 'Linked Visit not found');
  return visit;
}

async function orderHistory(tx: Transaction, order: StoredOrder) {
  const events = await tx.get(
    tenantRef(order.tenantId)
      .collection('auditLogs')
      .where('entityType', '==', 'order')
      .where('entityId', '==', order.id)
      .where('eventType', 'in', orderHistoryEntrySchema.shape.eventType.options)
      .orderBy('version', 'desc'),
  );
  return events.docs.map((doc) =>
    orderHistoryEntrySchema.strip().parse(doc.data()),
  );
}

export function orderDetail(actor: AuthPayload, orderId: string) {
  return db.runTransaction(
    async (tx) => {
      const { ref, order } = await orderForAction(
        tx,
        actor,
        orderId,
        'orders:read',
      );

      // One point-in-time snapshot for the balance, effective ledger and link.
      const token = canShareOrder(actor, order, 'orders:share')
        ? linkToken(actor.tenantId, orderId)
        : null;
      const showHistory = canSeeHistory(actor, order);
      const [link, collections, adjustments, repayments, history, visit] =
        await Promise.all([
          token && activeLink(tx, token),
          tx.get(ref.collection('payments').orderBy('paymentDate', 'desc')),
          tx.get(ref.collection('corrections').orderBy('version', 'asc')),
          tx.get(ref.collection('refunds').orderBy('createdAt', 'desc')),
          showHistory ? orderHistory(tx, order) : [],
          showHistory ? linkedVisit(tx, order) : null,
        ]);
      const corrections = adjustments.docs.map((doc) =>
        paymentCorrectionSchema.strip().parse(doc.data()),
      );
      const latest = new Map(
        corrections.map((entry) => [entry.paymentId, entry.effectiveAmount]),
      );
      const payments = collections.docs.map((doc) => {
        const payment = paymentSchema.strip().parse(doc.data());
        return {
          ...payment,
          effectiveAmount: latest.get(payment.id) ?? payment.amountPaid,
        };
      });
      const detail = {
        ...visibleOrderItem(actor, order),
        businessName: order.businessName,
        items: order.items,
        shareUrl: link && token ? shareUrl(token) : null,
        refunds: repayments.docs.map((doc) =>
          refundSchema.strip().parse(doc.data()),
        ),
      };
      if (hasPermission(actor.role, 'payments:read-corrections')) {
        const members = new Set([order.createdByUserId]);
        for (const payment of payments) members.add(payment.recordedByUserId);
        for (const refund of detail.refunds)
          members.add(refund.recordedByUserId);
        const names = await memberNames(tx, actor.tenantId, members);
        const withRecorder = (entry: { recordedByUserId: string }) => ({
          ...entry,
          recordedByName: names.get(entry.recordedByUserId),
        });
        return adminOrderDetailSchema.parse({
          ...detail,
          creatorName: names.get(order.createdByUserId),
          // Only the Tenant's sole Admin can read this projection.
          creatorRole:
            order.createdByUserId === actor.sub ? 'admin' : 'salesman',
          visit:
            visit &&
            adminOrderDetailSchema.shape.visit.unwrap().strip().parse(visit),
          payments: payments.map(withRecorder),
          refunds: detail.refunds.map(withRecorder),
          corrections,
          history,
          allowedActions: allowedOrderActions(order),
          canCorrectPayments:
            hasPermission(actor.role, 'payments:correct') &&
            payments.length > 0 &&
            order.refundedAmount === '0.00',
        });
      }
      return salesmanOrderDetailSchema.parse({
        ...detail,
        shopAvailable: await availableShopLink(
          tx,
          actor.tenantId,
          order.shopId,
        ),
        visit:
          visit &&
          salesmanOrderDetailSchema.shape.visit.unwrap().strip().parse(visit),
        refunds: detail.refunds.map(({ notes, reference, ...entry }) => entry),
        history: history.map(({ actorUserId, reason, ...entry }) => entry),
        payments: payments.map(
          ({ amountPaid, notes, reference, ...entry }) => entry,
        ),
      });
    },
    { readOnly: true },
  );
}

async function resolveLink(tx: Transaction, token: string) {
  const link = await activeLink(tx, token);
  if (!link) throw new CommandError(404, 'Order not found');
  const tenant = (await tx.get(tenantRef(link.tenantId))).data();
  const ref = orders(link.tenantId).doc(link.orderId);
  const order = (await tx.get(ref)).data();
  if (
    tenant?.status !== 'active' ||
    tenant.id !== link.tenantId ||
    order?.tenantId !== tenant.id ||
    order.id !== link.orderId
  )
    throw new CommandError(404, 'Order not found');
  return { tenant, order };
}

// Preview and public access share the same allowlist. Staff may still print
// after link expiry, without advertising an unavailable cancellation action.
function summary(order: StoredOrder, linkActive: boolean) {
  return orderSummarySchema.parse({
    ...balances(order),
    disclaimer: 'Not a tax invoice',
    cancellationRequest: order.cancellationRequest,
    cancellationAction: linkActive
      ? retailerCancellationAction(order, new Date().toISOString())
      : null,
    shopName: order.shopName,
    fulfilmentStage: order.fulfilmentStage,
    createdAt: order.createdAt,
    cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
    businessName: order.businessName,
    items: order.items.map(
      ({ productNameSnapshot, unitSellingPrice, quantity, subtotal }) => ({
        productNameSnapshot,
        unitSellingPrice,
        quantity,
        subtotal,
      }),
    ),
  });
}

export function orderSummary(actor: AuthPayload, orderId: string) {
  return db.runTransaction(
    async (tx) => {
      const { order } = await orderForAction(
        tx,
        actor,
        orderId,
        'orders:share',
      );
      const link = await activeLink(tx, linkToken(actor.tenantId, order.id));
      return summary(order, !!link);
    },
    { readOnly: true },
  );
}

export function publicOrder(token: string) {
  return db.runTransaction(
    async (tx) => {
      const { order } = await resolveLink(tx, token);
      return summary(order, true);
    },
    { readOnly: true },
  );
}

// Pending Shops normally have no Orders. Bound this single commit to 50
// Orders (up to five writes each) and reject the whole command on overflow.
const rejectionBatchSize = 50;

export async function cancelOrdersForShopRejection(
  tx: Transaction,
  actor: AuthPayload,
  shopId: string,
  reason: string,
  cancelledAt: string,
): Promise<{ cancelledOrderCount: number }> {
  const tenant = await checkActor(tx, actor, 'orders:cancel');
  if (!reason.trim()) throw new CommandError(400, 'A reason is required');
  const open = await tx.get(
    orders(tenant.id)
      .where('shopId', '==', shopId)
      .where('cancelledAt', '==', null)
      .where('dispatchedAt', '==', null)
      .where('fulfilmentStage', 'in', [
        'not_started',
        'preparing',
        'ready_for_dispatch',
      ])
      .limit(rejectionBatchSize + 1),
  );
  if (open.size > rejectionBatchSize)
    throw new CommandError(409, 'Too many open orders to reject this shop');
  const batch = open.docs.map((doc) => {
    const order = doc.data();
    if (order.tenantId !== tenant.id || order.id !== doc.id)
      throw new CommandError(409, 'Inconsistent shop orders');
    return order;
  });
  await cancelOrders(tx, tenant, batch, cancelledAt, {
    eventType: 'shop_rejected',
    reason: reason.trim(),
  });
  return { cancelledOrderCount: batch.length };
}

type LifecycleEvent = Exclude<OrderHistoryEntry['eventType'], 'submitted'>;
type LifecycleChange = Partial<
  Pick<
    StoredOrder,
    | 'fulfilmentStage'
    | 'fulfilmentStartedAt'
    | 'fulfilmentVersion'
    | 'dispatchedAt'
    | 'activeHolds'
    | 'cancelledAt'
    | 'cancellationRequest'
  >
>;

const notices = {
  fulfilment_advanced: 'Fulfilment advanced',
  fulfilment_corrected: 'Fulfilment corrected',
  admin_cancelled: 'Order cancelled by Admin',
  retailer_cancelled: 'Order cancelled by retailer',
  shop_rejected: 'Order cancelled after Shop rejection',
  cancellation_requested: 'Retailer requested cancellation',
  cancellation_approved: 'Cancellation approved',
  cancellation_rejected: 'Cancellation rejected',
  visit_accepted: 'Visit review hold released',
  visit_rejected: 'Order linked to a rejected Visit',
  order_released: 'Order review hold released',
} satisfies Record<LifecycleEvent, string>;

// All lifecycle changes write the same versioned projection and one event.
// A Hold change never writes an item, commercial amount or ledger entry.
function commitTransition(
  tx: Transaction,
  recipients: Awaited<ReturnType<typeof notificationRecipients>>,
  order: StoredOrder,
  change: LifecycleChange,
  eventType: LifecycleEvent,
  adminId: string,
  updatedAt: string,
  reason: string | null = null,
) {
  const patch = { ...change, version: order.version + 1, updatedAt };
  const next = { ...order, ...patch };
  tx.update(orders(order.tenantId).doc(order.id), {
    ...patch,
    ...orderIndex(next),
  });
  const retailer =
    eventType === 'retailer_cancelled' ||
    eventType === 'cancellation_requested';
  audit(
    tx,
    next,
    eventType,
    retailer ? null : adminId,
    reason,
    eventType === 'fulfilment_corrected' ? order.fulfilmentVersion : null,
  );

  const title = notices[eventType];
  const notice = {
    type: 'order_status' as const,
    relatedEntityId: order.id,
    title,
    message: order.shopName + ' · ' + title,
  };
  if (retailer || change.cancelledAt || eventType === 'visit_rejected')
    notifyUser(tx, recipients, adminId, notice);
  if (adminId !== order.createdByUserId)
    notifyUser(tx, recipients, order.createdByUserId, notice);
  return next;
}

// Each caller selects eligible Orders in this transaction. Cancellation
// removes active revenue once. Existing Payments become refundable as-is.
async function cancelOrders(
  tx: Transaction,
  tenant: Tenant,
  batch: StoredOrder[],
  cancelledAt: string,
  cause:
    | { eventType: 'retailer_cancelled' }
    | {
        eventType:
          'admin_cancelled' | 'shop_rejected' | 'cancellation_approved';
        reason: string;
      },
) {
  if (!batch.length) return [];
  const recipients = await notificationRecipients(tx, tenant, [
    tenant.adminId,
    ...batch.map((order) => order.createdByUserId),
  ]);
  await adjustRevenue(tx, tenant.id, batch, 'remove');
  return batch.map((order) => {
    const approved = cause.eventType === 'cancellation_approved';
    const pending = order.cancellationRequest === 'pending';
    const change: LifecycleChange = {
      cancelledAt,
      cancellationRequest: approved
        ? 'approved'
        : pending
          ? 'superseded'
          : order.cancellationRequest,
      // Approval resolves the Cancellation Hold only. Direct cancellation
      // ends Order review, leaving a separate Visit review untouched.
      activeHolds: order.activeHolds.filter(
        (hold) =>
          hold !== 'cancellation' && (approved || hold !== 'order_review'),
      ),
    };
    return commitTransition(
      tx,
      recipients,
      order,
      change,
      cause.eventType,
      tenant.adminId,
      cancelledAt,
      'reason' in cause ? cause.reason : null,
    );
  });
}

export function changeOrder(
  actor: AuthPayload,
  orderId: string,
  input: OrderTransitionCommand,
) {
  const { action, expectedVersion, submissionId } = input;
  return runCommand(
    actor,
    transitionPermission(action),
    'orders:' + action,
    { ...input, orderId },
    async (tx, tenant) => {
      const { order } = await loadOrder(tx, tenant.id, orderId);
      checkVersion(order, expectedVersion);
      if (!allowedOrderActions(order).includes(action))
        throw new CommandError(409, 'Order action is unavailable');
      if ('reason' in input && !input.reason.trim())
        throw new CommandError(400, 'A reason is required');

      const now = new Date().toISOString();
      let next: StoredOrder;
      if (action === 'cancel' || action === 'approve-cancellation') {
        [next] = await cancelOrders(tx, tenant, [order], now, {
          eventType:
            action === 'cancel' ? 'admin_cancelled' : 'cancellation_approved',
          reason: input.reason.trim(),
        });
      } else {
        const recipients = await notificationRecipients(tx, tenant, [
          order.createdByUserId,
        ]);
        let change: LifecycleChange;
        let event: LifecycleEvent;
        if (action === 'release-for-fulfilment') {
          change = {
            activeHolds: order.activeHolds.filter(
              (hold) => hold !== 'order_review',
            ),
          };
          event = 'order_released';
        } else if (action === 'reject-cancellation') {
          change = {
            cancellationRequest: 'rejected',
            activeHolds: order.activeHolds.filter(
              (hold) => hold !== 'cancellation',
            ),
          };
          event = 'cancellation_rejected';
        } else {
          change = advanceStage(order, input, now);
          event =
            action === 'correct-fulfilment'
              ? 'fulfilment_corrected'
              : 'fulfilment_advanced';
        }
        next = commitTransition(
          tx,
          recipients,
          order,
          change,
          event,
          actor.sub,
          now,
          'reason' in input ? input.reason.trim() : null,
        );
      }
      return orderTransitionReceiptSchema.parse({
        ...orderListItem(next),
        submissionId,
      });
    },
  );
}

export function cancelPublicOrder(input: CancelOrderInput) {
  return retailerCommand(input, 'cancel');
}

export function requestPublicCancellation(input: CancelOrderInput) {
  return retailerCommand(input, 'request');
}

function retailerCommand(
  input: CancelOrderInput,
  action: 'cancel' | 'request',
) {
  return db.runTransaction(async (tx) => {
    const { tenant, order } = await resolveLink(tx, input.token);
    return submitOnce(
      tx,
      tenant.id,
      null,
      'orders:retailer-' + action,
      input,
      async () => {
        const now = new Date().toISOString();
        if (retailerCancellationAction(order, now) !== action)
          throw new CommandError(409, 'Cancellation action is unavailable');
        if (action === 'cancel') {
          await cancelOrders(tx, tenant, [order], now, {
            eventType: 'retailer_cancelled',
          });
        } else {
          const recipients = await notificationRecipients(tx, tenant, [
            tenant.adminId,
            order.createdByUserId,
          ]);
          commitTransition(
            tx,
            recipients,
            order,
            {
              cancellationRequest: 'pending',
              activeHolds: [...order.activeHolds, 'cancellation'],
            },
            'cancellation_requested',
            tenant.adminId,
            now,
          );
        }
        return { success: true };
      },
    );
  });
}

export function reviewVisit(
  actor: AuthPayload,
  visitId: string,
  input: VisitReviewCommand,
) {
  const { tenantId } = actor;
  const ref = tenantRef(tenantId).collection('visits').doc(entityId(visitId));
  return runCommand(
    actor,
    'visits:review',
    'visits:review',
    { ...input, visitId },
    async (tx, tenant) => {
      const visit = (await tx.get(ref)).data();
      if (visit?.tenantId !== tenantId || visit.id !== visitId)
        throw new CommandError(404, 'Visit not found');
      if (
        visit.sessionStatus === 'active' ||
        visit.reviewStatus !== 'review_required' ||
        (visit.sessionStatus !== 'completed' && !visit.lateCompletedAt)
      )
        throw new CommandError(409, 'Visit is not ready for review');
      if (!input.reason.trim())
        throw new CommandError(400, 'A reason is required');

      // Each Visit Session can complete once. The Visit and linked Order are
      // read in the same transaction as the resolution and evidence deadline.
      const linked = visit.orderId
        ? (await loadOrder(tx, tenantId, visit.orderId)).order
        : null;
      if (
        linked &&
        (linked.visitId !== visitId ||
          linked.shopId !== visit.shopId ||
          linked.createdByUserId !== visit.salesmanId ||
          !linked.activeHolds.includes('visit_review'))
      )
        throw new CommandError(409, 'Inconsistent Visit order');

      const recipients = await notificationRecipients(tx, tenant, [
        tenant.adminId,
        visit.salesmanId,
      ]);
      const resolvedAt = new Date().toISOString();
      const accepted = input.decision === 'accept';
      const reviewStatus = accepted ? 'admin_accepted' : 'admin_rejected';
      await updateVisitRetention(
        tx,
        tenantId,
        visitId,
        { reviewStatus },
        resolvedAt,
      );
      tx.update(ref, {
        reviewedByUserId: actor.sub,
        reviewReason: input.reason.trim(),
      });

      recordVisitEvent(
        tx,
        actor,
        visitId,
        reviewStatus,
        resolvedAt,
        input.reason,
      );
      notifyUser(tx, recipients, visit.salesmanId, {
        type: 'visit_status',
        relatedEntityId: visitId,
        title: accepted ? 'Visit accepted by Admin' : 'Visit rejected by Admin',
        message:
          visit.shopName +
          ' · ' +
          (accepted ? 'Visit accepted.' : 'Visit rejected.'),
      });

      const changed: OrderListItem[] = [];
      if (linked) {
        const activeHolds = linked.activeHolds.filter(
          (hold) => hold !== 'visit_review',
        );
        if (!accepted && !linked.cancelledAt) activeHolds.push('order_review');
        const next = commitTransition(
          tx,
          recipients,
          linked,
          { activeHolds },
          accepted ? 'visit_accepted' : 'visit_rejected',
          actor.sub,
          resolvedAt,
          input.reason.trim(),
        );
        changed.push(orderListItem(next));
      }
      return visitReviewReceiptSchema.parse({
        visitId,
        reviewStatus,
        resolvedAt,
        orders: changed,
      });
    },
  );
}
