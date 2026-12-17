import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AuthPayload } from '@sales-app/shared';
import { tenantRef } from '../db/schema.js';
import {
  cancelPublicOrder,
  orders,
  publicOrder,
} from '../services/order.service.js';
import {
  correctPayment,
  placeOrder,
  recordPayment,
  recordRefund,
} from '../services/order-finance.service.js';
import {
  session,
  publicTokenFrom,
  createProduct,
  createShop,
  registerAdmin,
  registerSalesman,
} from './helpers/fixtures.js';

async function expectOneCommit(
  first: Promise<unknown>,
  second: Promise<unknown>,
) {
  const results = await Promise.allSettled([first, second]);
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  expect(results.find((result) => result.status === 'rejected')).toMatchObject({
    reason: { status: 409 },
  });
}

describe('Order persistence under concurrent writes', () => {
  let admin: AuthPayload;
  let salesman: AuthPayload;
  let outsider: AuthPayload;
  let shopId: string;
  let productId: string;

  beforeAll(async () => {
    const [owner, other] = await Promise.all([
      registerAdmin(),
      registerAdmin(),
    ]);
    admin = session(owner, 'admin');
    outsider = session(other, 'admin');
    salesman = session(await registerSalesman(owner), 'salesman');
    shopId = (await createShop(owner)).id;
    productId = (await createProduct(owner, 'Hand Soap', '25.50')).id;
  });

  function order() {
    return placeOrder(admin, {
      submissionId: randomUUID(),
      shopId,
      intakeMethod: 'phone',
      items: [{ productId, quantity: 1, expectedProductVersion: 1 }],
    });
  }

  const saved = (id: string) => orders(admin.tenantId).doc(id);
  const paymentHistory = async (id: string) =>
    (await saved(id).collection('payments').get()).docs;
  async function collectedOrder() {
    const submitted = await order();
    const { id } = submitted;
    const publicToken = publicTokenFrom(submitted);
    await recordPayment(admin, id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
    });
    const [payment] = await paymentHistory(id);
    return { id, publicToken, payment };
  }

  it('replays only committed ledger results, including a correction retried after a refund', async () => {
    const submitted = await order();
    const { id } = submitted;
    const pay = {
      submissionId: randomUUID(),
      paymentMethod: 'cash' as const,
      amountPaid: '10.00',
      notes: 'Private collection note',
    };
    const [original, duplicate] = await Promise.all([
      recordPayment(salesman, id, pay),
      recordPayment(salesman, id, pay),
    ]);
    expect(duplicate).toEqual(original);
    await expect(
      recordPayment({ ...salesman, tokenVersion: 1 }, id, pay),
    ).rejects.toMatchObject({ status: 401 });

    const correction = {
      submissionId: randomUUID(),
      expectedVersion: original.version,
      effectiveAmount: '9.00',
      reason: 'Private adjustment',
    };
    const corrected = await correctPayment(
      admin,
      id,
      original.payment.id,
      correction,
    );
    await expect(
      correctPayment(admin, id, original.payment.id, {
        ...correction,
        reason: 'Different',
      }),
    ).rejects.toMatchObject({ status: 409 });
    const refund = {
      submissionId: randomUUID(),
      expectedVersion: corrected.version + 1,
      amount: '2.00',
      refundMethod: 'upi' as const,
    };
    const receipts = tenantRef(admin.tenantId).collection('commandReceipts');
    await expect(
      recordRefund(salesman, id, {
        ...refund,
        expectedVersion: corrected.version,
      }),
    ).rejects.toMatchObject({
      status: 409,
    });
    expect((await receipts.doc(refund.submissionId).get()).exists).toBe(false);
    await cancelPublicOrder({
      submissionId: randomUUID(),
      token: publicTokenFrom(submitted),
    });
    const [refunded, retried] = await Promise.all([
      recordRefund(salesman, id, refund),
      recordRefund(salesman, id, refund),
    ]);
    expect(retried).toEqual(refunded);
    expect(refunded).toMatchObject({ refundDue: '7.00', version: 5 });
    await expect(
      correctPayment(admin, id, original.payment.id, correction),
    ).resolves.toEqual(corrected);
    await expect(recordPayment(salesman, id, pay)).resolves.toEqual(original);
    expect((await saved(id).get()).data()).toMatchObject({
      paidAmount: '9.00',
      refundedAmount: '2.00',
      version: 5,
    });
    for (const collection of ['payments', 'corrections', 'refunds'])
      expect((await saved(id).collection(collection).get()).size).toBe(1);
    for (const input of [pay, correction]) {
      const receipt = (await receipts.doc(input.submissionId).get()).data();
      expect(JSON.stringify(receipt)).not.toContain('Private');
    }
  });

  it('rejects duplicate lines without an order or notifications', async () => {
    const line = { productId, quantity: 1, expectedProductVersion: 1 };
    const counts = () =>
      Promise.all(
        ['orders', 'notifications', 'auditLogs'].map(
          async (path) =>
            (await tenantRef(admin.tenantId).collection(path).get()).size,
        ),
      );
    const before = await counts();
    await expect(
      placeOrder(admin, {
        submissionId: randomUUID(),
        shopId,
        intakeMethod: 'phone',
        items: [line, line],
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await counts()).toEqual(before);
  });

  it('rejects cross-Tenant ledger writes and inactive sessions', async () => {
    const { id } = await order();
    await expect(
      recordPayment(outsider, id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      recordPayment({ ...salesman, tokenVersion: 1 }, id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      recordRefund(outsider, id, {
        expectedVersion: 1,
        submissionId: randomUUID(),
        amount: '1.00',
        refundMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await paymentHistory(id)).toHaveLength(0);
  });

  it('serializes competing partial payments and collects exactly the remainder', async () => {
    const { id } = await order();
    await expectOneCommit(
      recordPayment(admin, id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
        amountPaid: '19.25',
      }),
      recordPayment(salesman, id, {
        submissionId: randomUUID(),
        paymentMethod: 'upi',
        amountPaid: '19.25',
      }),
    );
    await expect(
      recordPayment(admin, id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }),
    ).resolves.toMatchObject({ paidAmount: '25.50', paymentStatus: 'paid' });
    const history = await paymentHistory(id);
    expect(history.map((row) => row.get('amountPaid')).sort()).toEqual([
      '19.25',
      '6.25',
    ]);
  });

  it('applies only one Retailer cancellation and keeps prior collections untouched', async () => {
    const { id, publicToken } = await collectedOrder();
    await expectOneCommit(
      cancelPublicOrder({ submissionId: randomUUID(), token: publicToken }),
      cancelPublicOrder({ submissionId: randomUUID(), token: publicToken }),
    );
    const tenant = tenantRef(admin.tenantId);
    const audit = await tenant
      .collection('auditLogs')
      .where('entityId', '==', id)
      .where('eventType', '==', 'retailer_cancelled')
      .get();
    const notifications = await tenant
      .collection('notifications')
      .where('relatedEntityId', '==', id)
      .where('type', '==', 'order_status')
      .get();
    expect(audit.size).toBe(1);
    expect(notifications.size).toBe(1);
    expect(
      (await paymentHistory(id)).map((row) => row.get('amountPaid')),
    ).toEqual(['25.50']);
  });

  it('only includes a competing Payment if it committed before cancellation', async () => {
    const submitted = await order();
    const { id } = submitted;
    const publicToken = publicTokenFrom(submitted);
    const [cancel, collect] = await Promise.allSettled([
      cancelPublicOrder({ submissionId: randomUUID(), token: publicToken }),
      recordPayment(salesman, id, {
        submissionId: randomUUID(),
        amountPaid: '10.50',
        paymentMethod: 'upi',
      }),
    ]);
    expect(cancel.status).toBe('fulfilled');
    if (collect.status === 'rejected')
      expect(collect.reason).toMatchObject({ status: 409 });
    await expect(
      recordPayment(admin, id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 409 });
    const row = (await saved(id).get()).data();
    expect(row?.cancelledAt).toBeTruthy();
    expect(row?.paidAmount).toBe(
      collect.status === 'fulfilled' ? '10.50' : '0.00',
    );
    expect(
      (await paymentHistory(id)).map((entry) => entry.get('amountPaid')),
    ).toEqual(collect.status === 'fulfilled' ? ['10.50'] : []);
  });

  it('protects the original and all corrections, including a correction to zero', async () => {
    const { id, payment, publicToken } = await collectedOrder();
    const input = {
      submissionId: randomUUID(),
      expectedVersion: 2,
      effectiveAmount: '0.00',
      reason: 'Collected for a different order',
    };
    await expect(
      correctPayment(salesman, id, payment.id, input),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      correctPayment(admin, id, payment.id, { ...input, reason: ' ' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      correctPayment(admin, id, payment.id, {
        ...input,
        effectiveAmount: '25.51',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      recordRefund(admin, id, {
        submissionId: randomUUID(),
        expectedVersion: 2,
        amount: '1.00',
        refundMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await cancelPublicOrder({ submissionId: randomUUID(), token: publicToken });
    await expect(
      correctPayment(admin, id, payment.id, { ...input, expectedVersion: 3 }),
    ).resolves.toMatchObject({
      paymentStatus: 'unpaid',
      paidAmount: '0.00',
      refundStatus: 'not_required',
      refundDue: '0.00',
    });
    expect((await payment.ref.get()).data()).toEqual(payment.data());
    const corrections = await saved(id)
      .collection('corrections')
      .where('paymentId', '==', payment.id)
      .get();
    expect(corrections.size).toBe(1);
    expect(corrections.docs[0].data()).toMatchObject({
      effectiveAmount: input.effectiveAmount,
      reason: input.reason,
      correctedByUserId: admin.sub,
    });
  });

  it('caps competing repayments at the corrected balance and exposes only totals publicly', async () => {
    const { id, publicToken, payment } = await collectedOrder();
    await cancelPublicOrder({ submissionId: randomUUID(), token: publicToken });
    await correctPayment(admin, id, payment.id, {
      submissionId: randomUUID(),
      expectedVersion: 3,
      effectiveAmount: '21.15',
      reason: 'Entered the wrong amount',
    });
    await expect(
      recordRefund(admin, id, {
        submissionId: randomUUID(),
        expectedVersion: 4,
        amount: '0.00',
        refundMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expectOneCommit(
      recordRefund(admin, id, {
        submissionId: randomUUID(),
        expectedVersion: 4,
        amount: '12.00',
        refundMethod: 'cash',
      }),
      recordRefund(salesman, id, {
        submissionId: randomUUID(),
        expectedVersion: 4,
        amount: '12.00',
        refundMethod: 'upi',
      }),
    );
    await expect(
      recordRefund(salesman, id, {
        submissionId: randomUUID(),
        expectedVersion: 5,
        amount: '9.16',
        refundMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 409 });
    const summary = await publicOrder(publicToken);
    expect(summary).toMatchObject({
      refundStatus: 'partially_refunded',
      refundedAmount: '12.00',
      refundDue: '9.15',
    });
    for (const secret of [
      admin.sub,
      salesman.sub,
      payment.id,
      'Entered the wrong amount',
      'refundMethod',
    ]) {
      expect(JSON.stringify(summary)).not.toContain(secret);
    }
    await expect(
      recordRefund(salesman, id, {
        submissionId: randomUUID(),
        expectedVersion: 5,
        amount: '9.15',
        refundMethod: 'upi',
      }),
    ).resolves.toMatchObject({
      paidAmount: '21.15',
      paymentStatus: 'partially_paid',
      refundedAmount: '21.15',
      refundStatus: 'refunded',
      refundDue: '0.00',
    });
    const refunds = await saved(id).collection('refunds').get();
    expect(refunds.size).toBe(2);
    expect(refunds.docs.map((r) => r.data())).toContainEqual(
      expect.objectContaining({
        recordedByUserId: salesman.sub,
        amount: '9.15',
      }),
    );
  });

  it('serializes the first refund against a competing correction and locks later changes', async () => {
    const { id, publicToken, payment } = await collectedOrder();
    await cancelPublicOrder({ submissionId: randomUUID(), token: publicToken });
    const correction = {
      submissionId: randomUUID(),
      expectedVersion: 3,
      effectiveAmount: '5.00',
      reason: 'Actual collection',
    };
    await expectOneCommit(
      correctPayment(admin, id, payment.id, correction),
      recordRefund(salesman, id, {
        submissionId: randomUUID(),
        // This still fits after the proposed correction. A balance check
        // alone would incorrectly allow both stale submissions to commit.
        expectedVersion: 3,
        amount: '1.00',
        refundMethod: 'upi',
      }),
    );
    const state = (await saved(id).get()).data()!;
    if (state.paidAmount === '5.00') {
      expect(state.refundedAmount).toBe('0.00');
      await recordRefund(admin, id, {
        expectedVersion: state.version,
        submissionId: randomUUID(),
        amount: '1.00',
        refundMethod: 'cash',
      });
    } else {
      expect(state).toMatchObject({
        paidAmount: '25.50',
        refundedAmount: '1.00',
      });
    }
    await expect(
      correctPayment(admin, id, payment.id, {
        ...correction,
        expectedVersion: (await saved(id).get()).get('version'),
        submissionId: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('checks the cumulative total across payments and rejects a stale correction even within the cap', async () => {
    const { id } = await order();
    const first = await recordPayment(admin, id, {
      submissionId: randomUUID(),
      paymentMethod: 'upi',
      amountPaid: '5.00',
    });
    const second = await recordPayment(salesman, id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
      amountPaid: '20.00',
    });
    const correction = {
      submissionId: randomUUID(),
      expectedVersion: first.version,
      effectiveAmount: '5.50',
      reason: 'Misread receipt',
    };
    await expect(
      correctPayment(admin, id, first.payment.id, correction),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      correctPayment(admin, id, first.payment.id, {
        ...correction,
        expectedVersion: second.version,
        effectiveAmount: '5.51',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      correctPayment(admin, id, first.payment.id, {
        ...correction,
        expectedVersion: second.version,
      }),
    ).resolves.toMatchObject({
      paidAmount: '25.50',
      outstandingAmount: '0.00',
      paymentStatus: 'paid',
    });
  });

  it('permits only the Refund when collection races repayment of a Cancelled Order', async () => {
    const submitted = await order();
    const { id } = submitted;
    await recordPayment(admin, id, {
      submissionId: randomUUID(),
      amountPaid: '10.00',
      paymentMethod: 'cash',
    });
    await cancelPublicOrder({
      submissionId: randomUUID(),
      token: publicTokenFrom(submitted),
    });
    await expectOneCommit(
      recordPayment(admin, id, {
        submissionId: randomUUID(),
        amountPaid: '1.00',
        paymentMethod: 'upi',
      }),
      recordRefund(salesman, id, {
        submissionId: randomUUID(),
        expectedVersion: 3,
        amount: '10.00',
        refundMethod: 'upi',
      }),
    );
    expect((await saved(id).get()).data()).toMatchObject({
      version: 4,
      paidAmount: '10.00',
      refundedAmount: '10.00',
    });
    expect(await paymentHistory(id)).toHaveLength(1);
  });
});
