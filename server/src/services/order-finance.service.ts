import { randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  DocumentReference,
  Transaction,
} from 'firebase-admin/firestore';
import {
  CANCELLATION_WINDOW_HOURS,
  MAX_ORDER_LINES,
  canShareOrder,
  isAvailableShop,
  orderReceiptSchema,
  orderPreviewSchema,
  orderSubmissionStatusSchema,
  paymentReceiptSchema,
  refundReceiptSchema,
  paymentCorrectionReceiptSchema,
  type AuthPayload,
  type CreateOrderInput,
  type OrderDraft,
  type CreatePaymentBodyInput,
  type MarkAsPaidInput,
  type CorrectPaymentInput,
  type CreateRefundInput,
  type Payment,
  type PaymentCorrection,
  type Refund,
} from '@sales-app/shared';
import { db } from '../db/connection.js';
import { runCommand, submitOnce } from '../db/commands.js';
import { CommandError } from '../db/errors.js';
import {
  checkActor,
  entityId,
  products,
  shops,
  tenantRef,
} from '../db/schema.js';
import { notificationRecipients, notifyUser } from './notification.service.js';
import { visibleProduct } from './product.service.js';
import {
  activeLink,
  adjustRevenue,
  audit,
  balances,
  checkVersion,
  linkRef,
  linkToken,
  orderForAction,
  orderIndex,
  orderListItem,
  orders,
  paise,
  rupees,
  shareUrl,
  type StoredOrder,
} from './order.service.js';

// Read both the Session and its Shop lock before the first write. A late
// Order must never close a different Salesman's newer Session.
async function visitForOrder(
  tx: Transaction,
  actor: AuthPayload,
  { shopId, intakeMethod, visitId }: CreateOrderInput,
  createdAt: string,
) {
  if (!visitId) {
    if (actor.role === 'salesman' && intakeMethod === 'in_person')
      throw new CommandError(400, 'An in-person field order requires a visit');
    return null;
  }
  if (actor.role !== 'salesman' || intakeMethod !== 'in_person')
    throw new CommandError(
      403,
      'Only the visiting salesman can complete a visit',
    );
  const tenant = tenantRef(actor.tenantId);
  const ref = tenant.collection('visits').doc(entityId(visitId));
  const lock = tenant.collection('activeVisits').doc(shopId);
  const [session, current] = await tx.getAll(ref, lock);
  const visit = session.data();
  if (
    visit?.tenantId !== actor.tenantId ||
    visit.id !== visitId ||
    visit.shopId !== shopId ||
    visit.salesmanId !== actor.sub
  )
    throw new CommandError(404, 'Visit not found');
  if (
    visit.orderId ||
    visit.sessionStatus === 'completed' ||
    visit.reviewStatus === 'admin_rejected'
  )
    throw new CommandError(409, 'Visit cannot receive another order');

  const active = visit.sessionStatus === 'active';
  const onTime = active && visit.expiresAt > createdAt;
  const ownsLock = current.get('visitId') === visitId;
  if (onTime && !ownsLock)
    throw new CommandError(409, 'Visit is no longer active');
  const needsReview = visit.reviewStatus === 'review_required';
  if (!onTime && !needsReview)
    throw new CommandError(409, 'Late visit already resolved');

  return {
    needsReview,
    link(orderId: string) {
      const change = onTime
        ? { sessionStatus: 'completed', endedAt: createdAt }
        : active
          ? { sessionStatus: 'expired', endedAt: visit.expiresAt }
          : {};
      tx.update(ref, { ...change, orderId });
      if (ownsLock) tx.delete(lock);
    },
  };
}

const day = 24 * 60 * 60 * 1000;

const submittedState = {
  paidAmount: '0.00',
  refundedAmount: '0.00',
  version: 1,
  fulfilmentStage: 'not_started',
  fulfilmentVersion: 1,
  cancellationRequest: null,
  fulfilmentStartedAt: null,
  dispatchedAt: null,
  cancelledAt: null,
} as const;

function acknowledgement(order: StoredOrder, token: string | null) {
  return orderReceiptSchema.parse({
    ...orderListItem(order),
    businessName: order.businessName,
    items: order.items,
    submissionId: order.submissionId,
    shareUrl: token && shareUrl(token),
  });
}

// Review and submission read the same bounded catalog, Shop and exact prices.
// Only submission checks the reviewed versions and persists snapshots.
async function priceOrder(
  tx: Transaction,
  actor: AuthPayload,
  input: OrderDraft | CreateOrderInput,
) {
  const { shopId, intakeMethod, items } = input;
  const { tenantId } = actor;
  if (!items.length || items.length > MAX_ORDER_LINES)
    throw new CommandError(400, 'Invalid number of products');
  const catalog = products(tenantId);
  const requested = items.map((item) =>
    catalog.doc(entityId(item.productId).toLowerCase()),
  );
  if (new Set(requested.map((ref) => ref.id)).size !== items.length)
    throw new CommandError(400, 'Select each product once');

  const shop = (await tx.get(shops(tenantId).doc(entityId(shopId)))).data();
  if (shop?.tenantId !== tenantId || shop.id !== shopId)
    throw new CommandError(404, 'Shop not found');
  if (!isAvailableShop(shop))
    throw new CommandError(409, 'This shop is unavailable for orders');

  const snapshots = await tx.getAll(...requested);
  let total = 0n;
  const lines = snapshots.map((snapshot, index) => {
    const product = snapshot.data();
    if (
      product?.tenantId !== tenantId ||
      product.id !== snapshot.id ||
      product.archivedAt
    )
      throw new CommandError(400, 'Product unavailable', {
        productId: items[index].productId,
      });
    const { quantity } = items[index];
    if (
      'submissionId' in input &&
      product.version !== input.items[index].expectedProductVersion
    )
      throw new CommandError(
        409,
        'Product changed. Review the current price before submitting.',
        visibleProduct(actor, snapshot.id, product),
      );
    const subtotal = paise(product.sellingPrice) * BigInt(quantity);
    total += subtotal;
    return {
      productId: snapshot.id,
      expectedProductVersion: product.version,
      quantity,
      unitSellingPrice: product.sellingPrice,
      productNameSnapshot: product.name,
      subtotal: rupees(subtotal),
    };
  });

  return {
    shopId,
    shopName: shop.name,
    intakeMethod,
    items: lines,
    totalAmount: rupees(total),
  };
}

export function previewOrder(actor: AuthPayload, draft: OrderDraft) {
  return db.runTransaction(
    async (tx) => {
      await checkActor(tx, actor, 'orders:submit');
      return orderPreviewSchema.parse(await priceOrder(tx, actor, draft));
    },
    { readOnly: true },
  );
}

// A missing receipt does not rule out an in-flight commit. The client keeps
// the same submission ID on explicit retry. Never return links or other actors' receipts.
export function orderSubmissionStatus(
  actor: AuthPayload,
  submissionId: string,
) {
  return db.runTransaction(
    async (tx) => {
      const tenant = await checkActor(tx, actor, 'orders:submit');
      const receipt = (
        await tx.get(
          tenantRef(tenant.id)
            .collection('commandReceipts')
            .doc(submissionId.toLowerCase()),
        )
      ).data();
      const ownSubmission =
        receipt?.actorId === actor.sub && receipt.command === 'orders:submit';
      return orderSubmissionStatusSchema.parse({
        submissionId,
        orderId: ownSubmission ? receipt.result.id : null,
      });
    },
    { readOnly: true },
  );
}

export async function placeOrder(actor: AuthPayload, input: CreateOrderInput) {
  const { shopId, intakeMethod, submissionId } = input;
  const { tenantId, sub } = actor;
  const id = randomUUID();
  const publicToken = linkToken(tenantId, id);
  return runCommand(
    actor,
    'orders:submit',
    'orders:submit',
    input,
    async (tx, tenant) => {
      const { shopName, items, totalAmount } = await priceOrder(
        tx,
        actor,
        input,
      );
      const now = Date.now();
      const createdAt = new Date(now).toISOString();
      const visit = await visitForOrder(tx, actor, input, createdAt);
      const order: StoredOrder = {
        submissionId,
        id,
        tenantId,
        businessName: tenant.name,
        shopId,
        shopName,
        createdByUserId: sub,
        intakeMethod,
        visitId: input.visitId ?? null,
        activeHolds: visit?.needsReview ? ['visit_review'] : [],
        items: items.map(({ expectedProductVersion, ...snapshot }) => snapshot),
        totalAmount,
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
      visit?.link(id);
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
          'Order for ₹' + order.totalAmount + ' placed for ' + shopName + '.',
      });
      return acknowledgement(order, publicToken);
    },
    {
      store: ({ id, activeHolds }) => ({ id, activeHolds }),
      async replay(tx, { id, activeHolds }) {
        const { order } = await orderForAction(tx, actor, id, 'orders:share');
        const token = linkToken(tenantId, id);
        // Rebuild the original acknowledgement from immutable item snapshots.
        // Later ledger and fulfilment changes belong only on a fresh detail read.
        return acknowledgement(
          {
            ...order,
            ...submittedState,
            activeHolds,
            updatedAt: order.createdAt,
          },
          (await activeLink(tx, token)) ? token : null,
        );
      },
    },
  );
}

const ledger = {
  'payments:record': { collection: 'payments', event: 'payment_recorded' },
  'payments:correct': { collection: 'corrections', event: 'payment_corrected' },
  'refunds:record': { collection: 'refunds', event: 'refund_recorded' },
} as const;
type LedgerAction = keyof typeof ledger;
type LedgerEntry = Payment | PaymentCorrection | Refund;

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
    const entries = ref.collection(
      ledger[action].collection,
    ) as CollectionReference<LedgerEntry & { tenantId: string }>;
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
        audit(tx, next, ledger[action].event, actor.sub);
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
        notes: input.notes ?? null,
        reference: input.reference ?? null,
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
      checkVersion(order, input.expectedVersion);
      if (!reason.trim()) throw new CommandError(400, 'A reason is required');
      if (paise(order.refundedAmount) > 0n)
        throw new CommandError(409, 'A refund has already been recorded');
      const paymentRef = ref.collection('payments').doc(entityId(paymentId));
      const payment = (await tx.get(paymentRef)).data();
      if (
        payment?.tenantId !== actor.tenantId ||
        payment.orderId !== orderId ||
        payment.id !== paymentId
      )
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
      checkVersion(order, input.expectedVersion);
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
        notes: input.notes ?? null,
        reference: input.reference ?? null,
      };
      return { change: { refundedAmount: rupees(total) }, entry: refund };
    },
  ).then(({ entry, ...balance }) =>
    refundReceiptSchema.parse({ ...balance, refund: entry }),
  );
}
