import { createHash, createHmac, randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  DocumentReference,
  Transaction,
} from 'firebase-admin/firestore';
import type {
  AuthPayload,
  CancelOrderInput,
  CreateOrderInput,
  CreatePaymentBodyInput,
  MarkAsPaidInput,
  CorrectPaymentInput,
  CreateRefundInput,
  Order,
  OrderListItem,
  Payment,
  PaymentCorrection,
  Refund,
} from '@sales-app/shared';
import {
  CANCELLATION_WINDOW_HOURS,
  canReadOrder,
  canShareOrder,
  hasPermission,
  isAvailableShop,
  adminOrderDetailSchema,
  salesmanOrderDetailSchema,
  orderReceiptSchema,
  orderSummarySchema,
  paymentReceiptSchema,
  refundReceiptSchema,
  paymentCorrectionReceiptSchema,
  paymentSchema,
  refundSchema,
  paymentCorrectionSchema,
} from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { runCommand, submitOnce } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  entityId,
  products,
  shops,
  tenantRef,
  type Tenant,
} from '../db/schema.js';
import { notificationRecipients, notifyUser } from './notification.service.js';

type StoredOrder = Omit<
  Order,
  'paymentStatus' | 'outstandingAmount' | 'refundStatus' | 'refundDue'
> & {
  tenantId: string;
  submissionId: string;
  fulfilmentStartedAt: string | null;
  dispatchedAt: string | null;
};

export const orders = (tenantId: string) =>
  tenantRef(tenantId).collection('orders') as CollectionReference<
    StoredOrder & ReturnType<typeof orderIndex>
  >;

// Only the digest is persisted. The server can reproduce the same link for a
// permitted re-share without persisting a bearer token in any document.
function linkToken(tenantId: string, orderId: string) {
  return createHmac('sha256', config.ORDER_LINK_SECRET)
    .update(tenantId + '/' + orderId)
    .digest('base64url');
}

function shareUrl(token: string) {
  return config.PUBLIC_APP_ORIGIN + '/order#' + token;
}

function linkRef(token: string) {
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

const rupees = (amount: bigint) =>
  String(amount / 100n) + '.' + String(amount % 100n).padStart(2, '0');

const tenantRevenue = 'tenant';

export function revenueRef(tenantId: string, creatorId = tenantRevenue) {
  return tenantRef(tenantId).collection('revenue').doc(creatorId);
}

// Group exact paise by Tenant and Creator before the first write. Several
// Orders in the same cancellation may contribute to the same balance.
async function adjustRevenue(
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

function balances(order: StoredOrder) {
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
function orderIndex(order: StoredOrder) {
  const { paymentStatus, refundStatus } = balances(order);
  return {
    shopNameKey: order.shopName.toLowerCase(),
    statusKeys: [
      order.fulfilmentStage,
      paymentStatus,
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
    createdAt: order.createdAt,
    version: order.version,
    fulfilmentStage: order.fulfilmentStage,
    cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
  };
}

function audit(
  tx: Transaction,
  order: StoredOrder,
  eventType: string,
  actorUserId: string | null,
  reason: string | null = null,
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
    createdAt: order.updatedAt,
  });
}

const day = 24 * 60 * 60 * 1000;

const submittedState = {
  paidAmount: '0.00',
  refundedAmount: '0.00',
  version: 1,
  fulfilmentStage: 'not_started',
  fulfilmentStartedAt: null,
  dispatchedAt: null,
  cancelledAt: null,
} as const;

function acknowledgement(order: StoredOrder, token: string | null) {
  return orderReceiptSchema.parse({
    ...orderListItem(order),
    items: order.items,
    submissionId: order.submissionId,
    shareUrl: token && shareUrl(token),
  });
}

export async function placeOrder(actor: AuthPayload, input: CreateOrderInput) {
  const { shopId, intakeMethod, items, submissionId } = input;
  const { tenantId, sub } = actor;
  const id = randomUUID();
  const publicToken = linkToken(tenantId, id);
  const catalog = products(tenantId);
  const requested = items.map((item) =>
    catalog.doc(entityId(item.productId).toLowerCase()),
  );
  if (
    !items.length ||
    new Set(requested.map((ref) => ref.id)).size !== items.length
  )
    throw new CommandError(400, 'Select each product once');

  return runCommand(
    actor,
    'orders:submit',
    'orders:submit',
    input,
    async (tx, tenant) => {
      const shop = (await tx.get(shops(tenantId).doc(entityId(shopId)))).data();
      if (shop?.tenantId !== tenantId)
        throw new CommandError(404, 'Shop not found');
      if (!isAvailableShop(shop))
        throw new CommandError(409, 'This shop is unavailable for orders');

      const snapshots = await tx.getAll(...requested);
      let total = 0n;
      const lines = snapshots.map((snapshot, index) => {
        const product = snapshot.data();
        if (product?.tenantId !== tenantId || product.archivedAt)
          throw new CommandError(400, 'Product unavailable');
        const { quantity } = items[index];
        const subtotal = paise(product.sellingPrice) * BigInt(quantity);
        total += subtotal;
        return {
          productId: snapshot.id,
          quantity,
          unitSellingPrice: product.sellingPrice,
          productNameSnapshot: product.name,
          subtotal: rupees(subtotal),
        };
      });

      const now = Date.now();
      const createdAt = new Date(now).toISOString();
      const order: StoredOrder = {
        submissionId,
        id,
        tenantId,
        shopId,
        shopName: shop.name,
        createdByUserId: sub,
        intakeMethod,
        visitId: null,
        items: lines,
        totalAmount: rupees(total),
        ...submittedState,
        createdAt,
        updatedAt: createdAt,
        cancellationWindowExpiresAt: new Date(
          now + CANCELLATION_WINDOW_HOURS * 3600000,
        ).toISOString(),
      };
      if (!canShareOrder(actor, order, 'orders:share'))
        throw new CommandError(403, 'Forbidden: Insufficient permissions');
      const recipients = await notificationRecipients(tx, tenant, [
        tenant.adminId,
      ]);
      await adjustRevenue(tx, tenantId, [order], 'add');
      tx.create(orders(tenantId).doc(id), { ...order, ...orderIndex(order) });
      tx.create(linkRef(publicToken), {
        tenantId,
        orderId: id,
        expiresAt: new Date(now + 30 * day).toISOString(),
        revokedAt: null,
      });
      audit(tx, order, 'submitted', sub);
      notifyUser(tx, recipients, tenant.adminId, {
        type: 'new_order',
        title: 'New order received',
        relatedEntityId: id,
        message:
          'Order for ₹' + order.totalAmount + ' placed for ' + shop.name + '.',
      });
      return acknowledgement(order, publicToken);
    },
    {
      store: ({ id }) => ({ id }),
      async replay(tx, { id }) {
        const { order } = await orderForAction(tx, actor, id, 'orders:share');
        const token = linkToken(tenantId, id);
        // Rebuild the original acknowledgement from immutable item snapshots.
        // Later ledger and fulfilment changes belong only on a fresh detail read.
        return acknowledgement(
          { ...order, ...submittedState, updatedAt: order.createdAt },
          (await activeLink(tx, token)) ? token : null,
        );
      },
    },
  );
}

const ledger = {
  'payments:record': 'payments',
  'payments:correct': 'corrections',
  'refunds:record': 'refunds',
};
type LedgerAction = keyof typeof ledger;
type LedgerEntry = Payment | PaymentCorrection | Refund;

// Load the persisted Creator and Tenant in the command transaction. In
// particular, a signing request must never rely on a prior detail response.
export async function orderForAction(
  tx: Transaction,
  actor: AuthPayload,
  orderId: string,
  action:
    'orders:read' | 'orders:share' | 'orders:request-signature' | LedgerAction,
) {
  await checkActor(tx, actor, action);
  const ref = orders(actor.tenantId).doc(entityId(orderId));
  const order = (await tx.get(ref)).data();
  if (order?.tenantId !== actor.tenantId || order.id !== ref.id)
    throw new CommandError(404, 'Order not found');
  if (
    (action === 'orders:read' && !canReadOrder(actor, order)) ||
    ((action === 'orders:share' || action === 'orders:request-signature') &&
      !canShareOrder(actor, order, action))
  )
    throw new CommandError(403, 'Forbidden: Insufficient permissions');
  return { ref, order };
}

// Every ledger writer reads and updates the same Order in one transaction.
// A conflicting writer must retry against the new balance before appending.
function changeBalance(
  actor: AuthPayload,
  orderId: string,
  action: LedgerAction,
  input:
    | CreatePaymentBodyInput
    | MarkAsPaidInput
    | CorrectPaymentInput
    | CreateRefundInput,
  apply: (
    tx: Transaction,
    ref: DocumentReference<StoredOrder>,
    order: StoredOrder,
    now: string,
  ) => Promise<{
    change: { paidAmount: string } | { refundedAmount: string };
    entry: LedgerEntry;
  }>,
) {
  return db.runTransaction(async (tx) => {
    const { ref, order } = await orderForAction(tx, actor, orderId, action);
    const entries = ref.collection(ledger[action]) as CollectionReference<
      LedgerEntry & { tenantId: string }
    >;
    return submitOnce(
      tx,
      actor.tenantId,
      actor.sub,
      action,
      { ...input, orderId },
      async () => {
        const updatedAt = new Date().toISOString();
        const { change, entry } = await apply(tx, ref, order, updatedAt);
        const version = order.version + 1;
        const next = { ...order, ...change, updatedAt, version };
        tx.create(entries.doc(entry.id), {
          ...entry,
          tenantId: actor.tenantId,
        });
        tx.update(ref, { ...change, updatedAt, version, ...orderIndex(next) });
        return {
          ...balances(next),
          submissionId: input.submissionId,
          version,
          entry,
        };
      },
      {
        // Keep the original balance, but no second copy of private ledger data.
        store: ({ entry, ...balance }) => ({ entryId: entry.id, balance }),
        async replay(tx, { entryId, balance }) {
          const saved = (await tx.get(entries.doc(entryId))).data();
          if (
            saved?.tenantId !== actor.tenantId ||
            saved.orderId !== orderId ||
            saved.id !== entryId
          )
            throw new CommandError(404, 'Ledger entry not found');
          const { tenantId, ...entry } = saved;
          return { ...balance, entry };
        },
      },
    );
  });
}

export function recordPayment(
  actor: AuthPayload,
  orderId: string,
  input: CreatePaymentBodyInput | MarkAsPaidInput,
) {
  return changeBalance(
    actor,
    orderId,
    'payments:record',
    input,
    async (_tx, _ref, order, paymentDate) => {
      if (order.cancelledAt)
        throw new CommandError(
          409,
          'Cannot record payment for a cancelled order',
        );
      const paid = paise(order.paidAmount);
      const remaining = paise(order.totalAmount) - paid;
      if (remaining <= 0n)
        throw new CommandError(409, 'Order is already fully paid');
      const amount =
        'amountPaid' in input ? paise(input.amountPaid) : remaining;
      if (amount <= 0n || amount > remaining)
        throw new CommandError(409, 'Payment must be within remaining balance');
      const id = randomUUID();
      const payment: Payment = {
        id,
        orderId,
        recordedByUserId: actor.sub,
        paymentDate,
        amountPaid: rupees(amount),
        paymentMethod: input.paymentMethod,
        notes: 'notes' in input ? (input.notes ?? null) : null,
      };
      return {
        change: { paidAmount: rupees(paid + amount) },
        entry: payment,
      };
    },
  ).then(({ entry, ...balance }) =>
    paymentReceiptSchema.parse({ ...balance, payment: entry }),
  );
}

export function correctPayment(
  actor: AuthPayload,
  orderId: string,
  paymentId: string,
  input: Omit<CorrectPaymentInput, 'paymentId'>,
) {
  const { effectiveAmount, reason } = input;
  return changeBalance(
    actor,
    orderId,
    'payments:correct',
    { ...input, paymentId },
    async (tx, ref, order, createdAt) => {
      if (!reason.trim()) throw new CommandError(400, 'A reason is required');
      if (paise(order.refundedAmount) > 0n)
        throw new CommandError(409, 'A refund has already been recorded');
      const paymentRef = ref.collection('payments').doc(entityId(paymentId));
      const payment = (await tx.get(paymentRef)).data();
      if (payment?.tenantId !== actor.tenantId || payment.orderId !== orderId)
        throw new CommandError(404, 'Payment not found');
      const corrections = ref.collection('corrections');
      const history = await tx.get(
        corrections
          .where('paymentId', '==', paymentId)
          .orderBy('version', 'desc')
          .limit(1),
      );
      const [latest] = history.docs;
      const previous = latest
        ? latest.get('effectiveAmount')
        : payment.amountPaid;
      const paid =
        paise(order.paidAmount) - paise(previous) + paise(effectiveAmount);
      if (paid > paise(order.totalAmount))
        throw new CommandError(409, 'Correction exceeds order total');
      const id = randomUUID();
      const correction: PaymentCorrection = {
        id,
        orderId,
        paymentId,
        correctedByUserId: actor.sub,
        effectiveAmount,
        reason: reason.trim(),
        createdAt,
        version: order.version + 1,
      };
      return { change: { paidAmount: rupees(paid) }, entry: correction };
    },
  ).then(({ entry, ...balance }) =>
    paymentCorrectionReceiptSchema.parse({ ...balance, correction: entry }),
  );
}

export function recordRefund(
  actor: AuthPayload,
  orderId: string,
  input: CreateRefundInput,
) {
  const { amount, refundMethod } = input;
  return changeBalance(
    actor,
    orderId,
    'refunds:record',
    input,
    async (_tx, _ref, order, createdAt) => {
      if (!order.cancelledAt)
        throw new CommandError(409, 'Only cancelled orders can be refunded');
      const value = paise(amount);
      const total = paise(order.refundedAmount) + value;
      if (value <= 0n || total > paise(order.paidAmount))
        throw new CommandError(409, 'Refund must be within refundable balance');
      const id = randomUUID();
      const refund: Refund = {
        id,
        orderId,
        recordedByUserId: actor.sub,
        createdAt,
        amount,
        refundMethod,
      };
      return { change: { refundedAmount: rupees(total) }, entry: refund };
    },
  ).then(({ entry, ...balance }) =>
    refundReceiptSchema.parse({ ...balance, refund: entry }),
  );
}

async function activeLink(tx: Transaction, token: string) {
  const link = (await tx.get(linkRef(token))).data();
  return link &&
    !link.revokedAt &&
    link.expiresAt > new Date().toISOString() &&
    linkToken(link.tenantId, link.orderId) === token
    ? link
    : null;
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
      const [link, collections, adjustments, repayments] = await Promise.all([
        token && activeLink(tx, token),
        tx.get(ref.collection('payments').orderBy('paymentDate', 'desc')),
        tx.get(ref.collection('corrections').orderBy('version', 'asc')),
        tx.get(ref.collection('refunds').orderBy('createdAt', 'desc')),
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
        ...orderListItem(order),
        items: order.items,
        shareUrl: link && token ? shareUrl(token) : null,
        refunds: repayments.docs.map((doc) =>
          refundSchema.strip().parse(doc.data()),
        ),
      };
      if (hasPermission(actor.role, 'payments:read-corrections')) {
        return adminOrderDetailSchema.parse({
          ...detail,
          payments,
          corrections,
          canCorrectPayments:
            hasPermission(actor.role, 'payments:correct') &&
            payments.length > 0 &&
            order.refundedAmount === '0.00',
        });
      }
      return salesmanOrderDetailSchema.parse({
        ...detail,
        payments: payments.map(({ amountPaid, notes, ...entry }) => entry),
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

export function publicOrder(token: string) {
  return db.runTransaction(
    async (tx) => {
      const { tenant, order } = await resolveLink(tx, token);
      return orderSummarySchema.parse({
        ...balances(order),
        disclaimer: 'Not a tax invoice',
        shopName: order.shopName,
        fulfilmentStage: order.fulfilmentStage,
        createdAt: order.createdAt,
        cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
        businessName: tenant.name,
        items: order.items.map(
          ({ productNameSnapshot, unitSellingPrice, quantity, subtotal }) => ({
            productNameSnapshot,
            unitSellingPrice,
            quantity,
            subtotal,
          }),
        ),
      });
    },
    { readOnly: true },
  );
}

// Each caller selects eligible Orders in this transaction. Both paths retain
// fulfilment history and the ledger, and update the same refund projection.
async function cancelOrders(
  tx: Transaction,
  tenant: Tenant,
  batch: StoredOrder[],
  cancelledAt: string,
  cause:
    | { eventType: 'retailer_cancelled' }
    | { eventType: 'shop_rejected'; reason: string },
) {
  if (!batch.length) return;
  const recipients = await notificationRecipients(tx, tenant, [
    tenant.adminId,
    ...batch.map((order) => order.createdByUserId),
  ]);
  await adjustRevenue(tx, tenant.id, batch, 'remove');
  const byAdmin = cause.eventType === 'shop_rejected';
  for (const order of batch) {
    const change = {
      cancelledAt,
      updatedAt: cancelledAt,
      version: order.version + 1,
    };
    const next = { ...order, ...change };
    tx.update(orders(tenant.id).doc(order.id), {
      ...change,
      ...orderIndex(next),
    });
    audit(
      tx,
      next,
      cause.eventType,
      byAdmin ? tenant.adminId : null,
      byAdmin ? cause.reason : null,
    );
    const notice = {
      type: 'order_status' as const,
      relatedEntityId: order.id,
      title: 'Order cancelled',
      message: byAdmin
        ? 'The shop was rejected and this order was cancelled.'
        : 'The retailer cancelled this order.',
    };
    notifyUser(tx, recipients, tenant.adminId, notice);
    if (tenant.adminId !== order.createdByUserId)
      notifyUser(tx, recipients, order.createdByUserId, notice);
  }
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

export function cancelPublicOrder(input: CancelOrderInput) {
  return db.runTransaction(async (tx) => {
    const { tenant, order } = await resolveLink(tx, input.token);
    return submitOnce(
      tx,
      tenant.id,
      null,
      'orders:retailer-cancel',
      input,
      async () => {
        if (
          order.cancelledAt ||
          order.fulfilmentStartedAt ||
          order.dispatchedAt ||
          order.fulfilmentStage !== 'not_started'
        )
          throw new CommandError(409, 'Direct cancellation is unavailable');
        const cancelledAt = new Date().toISOString();
        if (order.cancellationWindowExpiresAt <= cancelledAt)
          throw new CommandError(409, 'Cancellation window has expired');
        await cancelOrders(tx, tenant, [order], cancelledAt, {
          eventType: 'retailer_cancelled',
        });
        return { success: true };
      },
    );
  });
}
