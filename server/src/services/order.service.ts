import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  DocumentReference,
  Transaction,
} from 'firebase-admin/firestore';
import type {
  AuthPayload,
  CreateOrderInput,
  CreatePaymentBodyInput,
  MarkAsPaidInput,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  entityId,
  products,
  shops,
  tenantRef,
} from '../db/schema.js';
import { notifyUser } from './notification.service.js';

interface OrderItem {
  productId: string;
  productNameSnapshot: string;
  quantity: number;
  unitSellingPrice: string;
  subtotal: string;
}

interface Order {
  id: string;
  tenantId: string;
  shopId: string;
  shopName: string;
  createdByUserId: string;
  intakeMethod: CreateOrderInput['intakeMethod'];
  visitId: string | null;
  items: OrderItem[];
  totalAmount: string;
  paidAmount: string;
  refundedAmount: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  fulfilmentStage:
    | 'not_started'
    | 'preparing'
    | 'ready_for_dispatch'
    | 'dispatched'
    | 'delivered';
  fulfilmentStartedAt: string | null;
  dispatchedAt: string | null;
  cancelledAt: string | null;
  cancellationWindowExpiresAt: string;
}

export const orders = (tenantId: string) =>
  tenantRef(tenantId).collection('orders') as CollectionReference<Order>;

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

type Balance = Pick<
  Order,
  'totalAmount' | 'paidAmount' | 'refundedAmount' | 'cancelledAt'
>;
export function balances({
  totalAmount,
  paidAmount,
  refundedAmount,
  cancelledAt,
}: Balance) {
  const paid = paise(paidAmount);
  const refunded = paise(refundedAmount);
  return {
    paymentStatus:
      paid === 0n
        ? 'unpaid'
        : paid === paise(totalAmount)
          ? 'paid'
          : 'partially_paid',
    ...(cancelledAt && {
      refundStatus:
        paid === 0n
          ? 'not_required'
          : refunded === 0n
            ? 'due'
            : refunded === paid
              ? 'refunded'
              : 'partially_refunded',
      refundedAmount,
      refundDue: rupees(paid - refunded),
    }),
  };
}

function audit(
  tx: Transaction,
  order: Order,
  eventType: string,
  actorUserId: string | null,
) {
  const id = randomUUID();
  tx.create(tenantRef(order.tenantId).collection('auditLogs').doc(id), {
    id,
    tenantId: order.tenantId,
    actorUserId,
    entityType: 'order',
    entityId: order.id,
    eventType,
    createdAt: new Date().toISOString(),
  });
}

const day = 24 * 60 * 60 * 1000;

export async function placeOrder(
  actor: AuthPayload,
  { shopId, intakeMethod, items }: CreateOrderInput,
) {
  const { tenantId, sub } = actor;
  const id = randomUUID();
  const publicToken = randomBytes(32).toString('base64url');
  const catalog = products(tenantId);
  const requested = items.map((item) =>
    catalog.doc(entityId(item.productId).toLowerCase()),
  );
  if (
    !items.length ||
    new Set(requested.map((ref) => ref.id)).size !== items.length
  )
    throw new CommandError(400, 'Select each product once');

  return db.runTransaction(async (tx) => {
    const tenant = await checkActor(tx, actor);
    const shop = (await tx.get(shops(tenantId).doc(entityId(shopId)))).data();
    if (!shop) throw new CommandError(404, 'Shop not found');
    if (shop.archivedAt || shop.approvalStatus !== 'approved')
      throw new CommandError(409, 'This shop is unavailable for orders');

    const snapshots = await tx.getAll(...requested);
    let total = 0n;
    const lines = snapshots.map((snapshot, index) => {
      const product = snapshot.data();
      if (!product || product.archivedAt)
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
    const order: Order = {
      id,
      tenantId,
      shopId,
      shopName: shop.name,
      createdByUserId: sub,
      intakeMethod,
      visitId: null,
      items: lines,
      totalAmount: rupees(total),
      paidAmount: '0.00',
      refundedAmount: '0.00',
      createdAt,
      updatedAt: createdAt,
      version: 1,
      fulfilmentStage: 'not_started',
      fulfilmentStartedAt: null,
      dispatchedAt: null,
      cancelledAt: null,
      cancellationWindowExpiresAt: new Date(now + day).toISOString(),
    };
    tx.create(orders(tenantId).doc(id), order);
    tx.create(linkRef(publicToken), {
      tenantId,
      orderId: id,
      expiresAt: new Date(now + 30 * day).toISOString(),
      revokedAt: null,
    });
    audit(tx, order, 'submitted', sub);
    notifyUser(tx, tenantId, tenant.adminId, {
      type: 'new_order',
      title: 'New order received',
      relatedEntityId: id,
      message:
        'Order for ₹' + order.totalAmount + ' placed for ' + shop.name + '.',
    });
    return { ...order, ...balances(order), publicToken };
  });
}

// Every ledger writer reads and updates the same Order in one transaction.
// A conflicting writer must retry against the new balance before appending.
function changeBalance(
  actor: AuthPayload,
  orderId: string,
  apply: (
    tx: Transaction,
    ref: DocumentReference<Order>,
    order: Order,
    now: string,
  ) => Promise<{ paidAmount: string } | { refundedAmount: string }>,
) {
  const ref = orders(actor.tenantId).doc(entityId(orderId));
  return db.runTransaction(async (tx) => {
    await checkActor(tx, actor);
    const order = (await tx.get(ref)).data();
    if (!order) throw new CommandError(404, 'Order not found');
    const updatedAt = new Date().toISOString();
    const change = await apply(tx, ref, order, updatedAt);
    tx.update(ref, { ...change, updatedAt, version: order.version + 1 });
    const current = { ...order, ...change };
    return {
      id: order.id,
      totalAmount: order.totalAmount,
      paidAmount: current.paidAmount,
      cancelledAt: order.cancelledAt,
      ...balances(current),
    };
  });
}

export function recordPayment(
  actor: AuthPayload,
  orderId: string,
  input: CreatePaymentBodyInput | MarkAsPaidInput,
) {
  return changeBalance(actor, orderId, async (tx, ref, order, paymentDate) => {
    if (order.cancelledAt)
      throw new CommandError(
        409,
        'Cannot record payment for a cancelled order',
      );
    const paid = paise(order.paidAmount);
    const remaining = paise(order.totalAmount) - paid;
    if (remaining <= 0n)
      throw new CommandError(409, 'Order is already fully paid');
    const amount = 'amountPaid' in input ? paise(input.amountPaid) : remaining;
    if (amount <= 0n || amount > remaining)
      throw new CommandError(409, 'Payment must be within remaining balance');
    const id = randomUUID();
    tx.create(ref.collection('payments').doc(id), {
      id,
      tenantId: actor.tenantId,
      orderId,
      recordedByUserId: actor.sub,
      paymentDate,
      amountPaid: rupees(amount),
      paymentMethod: input.paymentMethod,
      notes: 'notes' in input ? (input.notes ?? null) : null,
    });
    return { paidAmount: rupees(paid + amount) };
  });
}

export function correctPayment(
  actor: AuthPayload,
  orderId: string,
  paymentId: string,
  { effectiveAmount, reason }: { effectiveAmount: string; reason: string },
) {
  return changeBalance(actor, orderId, async (tx, ref, order, createdAt) => {
    if (actor.role !== 'admin')
      throw new CommandError(403, 'Only the Admin can correct payments');
    if (!reason.trim()) throw new CommandError(400, 'A reason is required');
    if (paise(order.refundedAmount) > 0n)
      throw new CommandError(409, 'A refund has already been recorded');
    const paymentRef = ref.collection('payments').doc(entityId(paymentId));
    const payment = (await tx.get(paymentRef)).data();
    if (!payment) throw new CommandError(404, 'Payment not found');
    const corrections = paymentRef.collection('corrections');
    const latest = (
      await tx.get(corrections.orderBy('version', 'desc').limit(1))
    ).docs[0];
    const previous = latest
      ? latest.get('effectiveAmount')
      : payment.amountPaid;
    const paid =
      paise(order.paidAmount) - paise(previous) + paise(effectiveAmount);
    if (paid > paise(order.totalAmount))
      throw new CommandError(409, 'Correction exceeds order total');
    const id = randomUUID();
    tx.create(corrections.doc(id), {
      id,
      tenantId: actor.tenantId,
      orderId,
      paymentId,
      correctedByUserId: actor.sub,
      effectiveAmount,
      reason: reason.trim(),
      createdAt,
      version: order.version + 1,
    });
    return { paidAmount: rupees(paid) };
  });
}

export function recordRefund(
  actor: AuthPayload,
  orderId: string,
  {
    amount,
    refundMethod,
  }: { amount: string; refundMethod: MarkAsPaidInput['paymentMethod'] },
) {
  return changeBalance(actor, orderId, async (tx, ref, order, createdAt) => {
    if (!order.cancelledAt)
      throw new CommandError(409, 'Only cancelled orders can be refunded');
    const value = paise(amount);
    const total = paise(order.refundedAmount) + value;
    if (value <= 0n || total > paise(order.paidAmount))
      throw new CommandError(409, 'Refund must be within refundable balance');
    const id = randomUUID();
    tx.create(ref.collection('refunds').doc(id), {
      id,
      tenantId: actor.tenantId,
      orderId,
      recordedByUserId: actor.sub,
      createdAt,
      amount,
      refundMethod,
    });
    return { refundedAmount: rupees(total) };
  });
}

async function resolveLink(tx: Transaction, token: string) {
  const link = (await tx.get(linkRef(token))).data();
  if (!link || link.revokedAt || link.expiresAt <= new Date().toISOString())
    throw new CommandError(404, 'Order not found');
  const tenant = (await tx.get(tenantRef(link.tenantId))).data();
  const ref = orders(link.tenantId).doc(link.orderId);
  const order = (await tx.get(ref)).data();
  if (!tenant || tenant.status !== 'active' || !order)
    throw new CommandError(404, 'Order not found');
  return { tenant, ref, order };
}

export function publicOrder(token: string) {
  return db.runTransaction(
    async (tx) => {
      const { tenant, order } = await resolveLink(tx, token);
      const {
        id,
        shopName,
        fulfilmentStage,
        cancelledAt,
        totalAmount,
        paidAmount,
        createdAt,
        cancellationWindowExpiresAt,
      } = order;
      return {
        id,
        shopName,
        fulfilmentStage,
        cancelledAt,
        totalAmount,
        paidAmount,
        createdAt,
        cancellationWindowExpiresAt,
        businessName: tenant.name,
        ...balances(order),
        items: order.items.map(
          ({ productNameSnapshot, unitSellingPrice, quantity, subtotal }) => ({
            productNameSnapshot,
            unitSellingPrice,
            quantity,
            subtotal,
          }),
        ),
      };
    },
    { readOnly: true },
  );
}

export async function cancelPublicOrder(token: string) {
  await db.runTransaction(async (tx) => {
    const { tenant, ref, order } = await resolveLink(tx, token);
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
    tx.update(ref, {
      cancelledAt,
      updatedAt: cancelledAt,
      version: order.version + 1,
    });
    audit(tx, order, 'retailer_cancelled', null);
    const notice = {
      type: 'order_status' as const,
      relatedEntityId: order.id,
      title: 'Order cancelled',
      message: 'The retailer cancelled this order.',
    };
    notifyUser(tx, order.tenantId, tenant.adminId, notice);
    if (tenant.adminId !== order.createdByUserId)
      notifyUser(tx, order.tenantId, order.createdByUserId, notice);
  });
}
