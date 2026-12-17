import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  cancelOrderSchema,
  correctPaymentBodySchema,
  correctPaymentSchema,
  createPaymentBodySchema,
  markAsPaidSchema,
  createOrderSchema,
  createRefundSchema,
  MAX_ORDER_LINES,
  orderDraftSchema,
  orderItemSchema,
  orderPreviewSchema,
  orderSubmissionStatusSchema,
  orderReceiptSchema,
  orderSignatureStatusSchema,
  orderSigningLinkSchema,
  orderSummarySchema,
  requestOrderSignatureBodySchema,
  requestOrderSignatureSchema,
} from '../schemas/index';

const draft = {
  shopId: randomUUID(),
  intakeMethod: 'phone',
  items: [{ productId: randomUUID(), quantity: 3 }],
};
const submitted = {
  ...draft,
  items: [{ ...draft.items[0], expectedProductVersion: 1 }],
  submissionId: randomUUID(),
};
const summary = {
  id: randomUUID(),
  businessName: 'Sales',
  shopName: 'Corner Store',
  createdAt: '2026-12-15T10:00:00Z',
  updatedAt: '2026-12-15T10:00:00Z',
  cancellationWindowExpiresAt: '2026-12-16T10:00:00Z',
  fulfilmentStage: 'not_started',
  cancellationAction: 'cancel',
  cancellationRequest: null,
  totalAmount: '0.21',
  paymentStatus: 'unpaid',
  paidAmount: '0.00',
  outstandingAmount: '0.21',
  cancelledAt: null,
  refundStatus: null,
  refundedAmount: '0.00',
  refundDue: '0.00',
  disclaimer: 'Not a tax invoice',
  items: [
    {
      productNameSnapshot: 'Soap',
      quantity: 3,
      unitSellingPrice: '0.07',
      subtotal: '0.21',
    },
  ],
};

describe('Order wire boundaries', () => {
  it('separates a priced review from submission input and from an acknowledgement', () => {
    const preview = {
      ...draft,
      shopName: summary.shopName,
      totalAmount: summary.totalAmount,
      items: [{ ...submitted.items[0], ...summary.items[0] }],
    };
    expect(orderPreviewSchema.parse(preview)).toEqual(preview);
    expect(orderPreviewSchema.safeParse(draft).success).toBe(false);
    expect(orderDraftSchema.safeParse(preview).success).toBe(false);
    expect(
      createOrderSchema.safeParse({ ...preview, submissionId: randomUUID() })
        .success,
    ).toBe(false);
    expect(orderReceiptSchema.safeParse(preview).success).toBe(false);
    const pending = { submissionId: submitted.submissionId, orderId: null };
    expect(orderSubmissionStatusSchema.parse(pending)).toEqual(pending);
    expect(
      orderSubmissionStatusSchema.safeParse({ ...pending, shareUrl: 'private' })
        .success,
    ).toBe(false);
  });
  it('requires a submission UUID on each mutation, including quick pay and public cancellation', () => {
    for (const [schema, input] of [
      [createOrderSchema, { ...draft, items: submitted.items }],
      [createPaymentBodySchema, { amountPaid: '1.00', paymentMethod: 'cash' }],
      [markAsPaidSchema, { paymentMethod: 'cash' }],
      [
        correctPaymentSchema,
        {
          paymentId: randomUUID(),
          expectedVersion: 2,
          reason: 'Wrong amount',
          effectiveAmount: '0.00',
        },
      ],
      [
        createRefundSchema,
        { expectedVersion: 3, amount: '1.00', refundMethod: 'cash' },
      ],
      [cancelOrderSchema, { token: 'private' }],
    ] as const) {
      expect(
        schema.safeParse({ ...input, submissionId: randomUUID() }).success,
      ).toBe(true);
      expect(schema.safeParse(input).success).toBe(false);
      expect(
        schema.safeParse({ ...input, submissionId: 'invalid/key' }).success,
      ).toBe(false);
    }
  });

  it('bounds unique products, rejects tax and keeps Visit linkage out of saved drafts', () => {
    const items = Array.from({ length: MAX_ORDER_LINES }, () => ({
      productId: randomUUID(),
      quantity: 1,
      expectedProductVersion: 1,
    }));
    const linked = {
      ...submitted,
      visitId: randomUUID(),
      intakeMethod: 'in_person',
      items,
    };
    expect(createOrderSchema.parse(linked)).toEqual(linked);
    expect(
      orderDraftSchema.safeParse({ ...draft, visitId: linked.visitId }).success,
    ).toBe(false);
    for (const added of [
      { items: [...items, { ...items[0], productId: randomUUID() }] },
      {
        items: [
          items[0],
          { ...items[0], productId: items[0].productId.toUpperCase() },
        ],
      },
      { intakeMethod: 'phone' },
      { items: [{ ...items[0], taxRate: '18' }] },
      { taxAmount: '5.00' },
      { invoiceNumber: '0001' },
      { reviewStatus: 'auto_verified' },
    ])
      expect(createOrderSchema.safeParse({ ...linked, ...added }).success).toBe(
        false,
      );
  });

  it('keeps saved quantities distinct from submission intent and server confirmation', () => {
    expect(orderDraftSchema.parse(draft)).toEqual(draft);
    expect(createOrderSchema.safeParse(draft).success).toBe(false);
    expect(createOrderSchema.parse(submitted)).toEqual(submitted);
    expect(
      createOrderSchema.safeParse({ ...submitted, items: draft.items }).success,
    ).toBe(false);
    expect(
      orderDraftSchema.safeParse({ ...draft, items: submitted.items }).success,
    ).toBe(false);
    expect(orderDraftSchema.safeParse(submitted).success).toBe(false);
    expect(orderReceiptSchema.safeParse(submitted).success).toBe(false);
    for (const added of [
      { contact: 'private' },
      { paidAmount: '1.00' },
      { shareUrl: 'https://example.org' },
    ]) {
      expect(orderDraftSchema.safeParse({ ...draft, ...added }).success).toBe(
        false,
      );
    }
    expect(
      orderDraftSchema.safeParse({
        ...draft,
        items: [{ ...draft.items[0], unitSellingPrice: '1.00' }],
      }).success,
    ).toBe(false);
  });

  it('validates the snapshot and rejects private or non-standard fields in an Order Summary', () => {
    const item = { ...summary.items[0], productId: draft.items[0].productId };
    expect(orderItemSchema.parse(item)).toEqual(item);
    expect(orderSummarySchema.parse(summary)).toEqual(summary);
    for (const added of [
      { items: [item] },
      { items: [{ ...summary.items[0], subtotal: 0.21 }] },
      { createdAt: '15/12/2026' },
      { totalAmount: '0.2' },
      { totalAmount: 0.21 },
      { recordedByUserId: randomUUID() },
      { corrections: [] },
      { activeHolds: [] },
      { history: [] },
      { recipientEmail: 'private@example.org' },
      { signingUrl: 'https://example.org' },
      { taxAmount: '0.00' },
      { disclaimer: 'Invoice' },
    ]) {
      expect(
        orderSummarySchema.safeParse({ ...summary, ...added }).success,
      ).toBe(false);
    }
  });

  it('allows zero only in a reasoned correction and does not accept claimed ledger actors', () => {
    const correction = {
      submissionId: randomUUID(),
      expectedVersion: 2,
      paymentId: randomUUID(),
      effectiveAmount: '0.00',
      reason: 'Wrong payment',
    };
    expect(correctPaymentSchema.parse(correction)).toEqual(correction);
    const { paymentId, ...body } = correction;
    expect(correctPaymentBodySchema.parse(body)).toEqual(body);
    expect(correctPaymentBodySchema.safeParse(correction).success).toBe(false);
    for (const added of [
      { expectedVersion: undefined },
      { reason: '  ' },
      { effectiveAmount: '-1.00' },
      { correctedByUserId: randomUUID() },
    ]) {
      expect(
        correctPaymentSchema.safeParse({ ...correction, ...added }).success,
      ).toBe(false);
    }
    const refund = {
      submissionId: randomUUID(),
      expectedVersion: 4,
      amount: '0.2',
      refundMethod: 'upi',
    };
    expect(createRefundSchema.parse(refund).amount).toBe('0.20');
    for (const added of [
      { expectedVersion: undefined },
      { reference: ' ' },
      { notes: 'n'.repeat(501) },
      { amount: '0.00' },
      { amount: '5.001' },
      { recordedByUserId: randomUUID() },
    ]) {
      expect(
        createRefundSchema.safeParse({ ...refund, ...added }).success,
      ).toBe(false);
    }
  });

  it('accepts email only on explicit signing and separates signing links from provider status', () => {
    const orderId = summary.id;
    const recipientEmail = 'retailer@example.org';
    const signingUrl = 'https://example.org/request';
    expect(
      createOrderSchema.safeParse({ ...submitted, recipientEmail }).success,
    ).toBe(false);
    const input = { submissionId: randomUUID(), recipientEmail };
    expect(requestOrderSignatureSchema.parse({ orderId, ...input })).toEqual({
      orderId,
      ...input,
    });
    expect(
      requestOrderSignatureBodySchema.parse({
        ...input,
        recipientEmail: ' RETAILER@example.org ',
      }),
    ).toEqual(input);
    for (const invalid of [
      { recipientEmail },
      { submissionId: input.submissionId },
      { ...input, recipientEmail: 'invalid' },
      { ...input, orderId },
      { ...input, status: 'signed' },
      { ...input, signingUrl },
    ])
      expect(requestOrderSignatureBodySchema.safeParse(invalid).success).toBe(
        false,
      );
    expect(
      orderSigningLinkSchema.safeParse({ orderId, signingUrl }).success,
    ).toBe(true);
    for (const status of [
      'disabled',
      'not_requested',
      'draft',
      'pending',
      'signed',
      'declined',
      'cancelled',
      'expired',
      'failed',
    ]) {
      const result = { orderId, status, updatedAt: summary.updatedAt };
      expect(orderSignatureStatusSchema.parse(result)).toEqual(result);
      expect(
        orderSignatureStatusSchema.safeParse({ ...result, signingUrl }).success,
      ).toBe(false);
    }
  });
});
