import { describe, it, expect } from 'vitest';
import {
  registerBusinessSchema,
  createShopSchema,
  createOrderSchema,
  createProductSchema,
  createVisitSchema,
  fieldVisitSessionsSchema,
  visitSubmissionStatusSchema,
  visitPhotoUploadSchema,
  uploadedVisitPhotoSchema,
  createPaymentSchema,
  createEmployeeSchema,
  createEmployeeCommandSchema,
  createProductCommandSchema,
  createShopCommandSchema,
  createVisitCommandSchema,
  generateInviteCommandSchema,
  updateEmployeeSchema,
  updateProductCommandSchema,
  updateShopCommandSchema,
  registerSalesmanSchema,
  updateProfileSchema,
  accountSecuritySchema,
  tenantSettingsSchema,
  updateTenantSettingsSchema,
  offboardSalesmanSchema,
  requestClosureSchema,
  cancelClosureSchema,
  apiErrorSchema,
  authStateSchema,
  isGoogleLocalProfile,
} from '../schemas/index';

describe('Google-only local development', () => {
  const local = {
    profile: 'google-local',
    development: true,
    apiUrl: 'http://localhost:3001',
    projectId: 'demo-sales-app',
    authHost: '127.0.0.1:19089',
    dbHost: '127.0.0.1:18180',
  };
  it('requires an explicit profile even with both local emulators', () => {
    expect(isGoogleLocalProfile({ ...local, profile: undefined })).toBe(false);
    expect(isGoogleLocalProfile(local)).toBe(true);
  });
  it.each([
    { development: false },
    { profile: 'unknown' },
    { projectId: 'sales-live' },
    { authHost: undefined },
    { dbHost: 'example.org:8080' },
    { apiUrl: 'http://127.0.0.1:3001' },
  ])('rejects an unsafe or unknown profile setting %o', (change) => {
    expect(() => isGoogleLocalProfile({ ...local, ...change })).toThrow(
      /google-local/,
    );
  });
});

describe('Retention requests', () => {
  const submissionId = '1f7cdf12-62ab-460b-bc82-c6fcda07af36';
  const closureId = 'cabc0535-bfa9-49ba-8d12-e7b4f0ba2244';
  it('requires explicit confirmation and excludes internal worker controls', () => {
    for (const schema of [offboardSalesmanSchema, requestClosureSchema]) {
      const input = { submissionId, confirm: true };
      expect(schema.parse(input)).toEqual(input);
      for (const extra of [
        { confirm: false },
        { tenantId: closureId },
        { legalHold: false },
        { eraseAfter: '2027-01-01T00:00:00Z' },
        { storageKey: 'key' },
      ])
        expect(schema.safeParse({ ...input, ...extra }).success).toBe(false);
      expect(schema.safeParse({ submissionId }).success).toBe(false);
    }
  });
  it('binds cancellation to one closure without exposing the normal profile', () => {
    expect(cancelClosureSchema.safeParse({ submissionId }).success).toBe(false);
    expect(cancelClosureSchema.parse({ submissionId, closureId })).toEqual({
      submissionId,
      closureId,
    });
    const closure = {
      closureId,
      closureRequestedAt: '2027-01-01T00:00:00Z',
      eraseAfter: '2027-01-31T00:00:00Z',
    };
    const identityId = 'f0125b30-94b3-4fee-9843-a8d8bb8d457d';
    const recovery = {
      error: 'Closure pending',
      code: 'TENANT_CLOSING',
      identityId,
      ...closure,
    };
    const state = { status: 'tenantClosing', identityId, closure };
    expect(authStateSchema.parse(state)).toEqual(state);
    expect(authStateSchema.safeParse({ ...state, user: {} }).success).toBe(
      false,
    );
    expect(apiErrorSchema.parse(recovery)).toEqual(recovery);
    expect(
      apiErrorSchema.safeParse({ ...recovery, identityId: undefined }).success,
    ).toBe(false);
    expect(
      apiErrorSchema.safeParse({ ...recovery, email: 'private@demo.test' })
        .success,
    ).toBe(false);
  });
});

describe('Verified membership inputs', () => {
  const signup = { businessName: 'Soap Co', username: 'owner' };
  const employee = { username: 'seller', email: ' Sales@Example.org ' };
  const token = 'x'.repeat(43);

  it('collects a business profile without provider credentials', () => {
    expect(registerBusinessSchema.parse(signup)).toEqual(signup);
    expect(
      registerBusinessSchema.safeParse({ ...signup, businessName: 'X' })
        .success,
    ).toBe(false);
    expect(
      registerBusinessSchema.safeParse({ ...signup, username: 'ab' }).success,
    ).toBe(false);
    expect(registerSalesmanSchema.parse({ username: 'seller', token })).toEqual(
      { username: 'seller', token },
    );
  });

  it.each([
    { email: 'other@example.org' },
    { password: 'testvalue' },
    { role: 'admin' },
    { tenantId: 'another' },
  ])('rejects overposted identity or authority %o', (extra) => {
    expect(
      registerBusinessSchema.safeParse({ ...signup, ...extra }).success,
    ).toBe(false);
    expect(
      registerSalesmanSchema.safeParse({ username: 'seller', token, ...extra })
        .success,
    ).toBe(false);
  });

  it('requires and normalizes the direct recipient email', () => {
    expect(createEmployeeSchema.parse(employee)).toEqual({
      username: 'seller',
      email: 'sales@example.org',
    });
    expect(createEmployeeSchema.safeParse({ username: 'seller' }).success).toBe(
      false,
    );
    expect(
      createEmployeeSchema.safeParse({ ...employee, email: 'invalid' }).success,
    ).toBe(false);
    expect(
      createEmployeeSchema.safeParse({ ...employee, password: 'testvalue' })
        .success,
    ).toBe(false);
  });

  it('limits self-service edits to the phone number', () => {
    const change = { submissionId: shopId, phone: null };
    expect(updateProfileSchema.parse(change)).toEqual(change);
    expect(
      updateProfileSchema.safeParse({ ...change, newPassword: 'testvalue' })
        .success,
    ).toBe(false);
    expect(
      updateProfileSchema.safeParse({ submissionId: shopId }).success,
    ).toBe(false);
  });

  it('exposes the verified provider and session summary without credentials', () => {
    const summary = {
      user: {
        id: shopId,
        tenantId: productId,
        tenantName: 'Soap Co',
        username: 'owner',
        email: 'owner@example.org',
        phone: null,
        role: 'admin',
        status: 'active',
        createdAt: '2026-12-16T10:00:00Z',
      },
      provider: 'apple',
      signedInAt: '2026-12-16T10:00:00Z',
      expiresAt: '2026-12-23T10:00:00Z',
      otherSessionCount: 1,
    };
    expect(accountSecuritySchema.parse(summary)).toEqual(summary);
    for (const extra of [
      { provider: 'password' },
      { token: 'secret' },
      { otherSessionCount: -1 },
    ])
      expect(
        accountSecuritySchema.safeParse({ ...summary, ...extra }).success,
      ).toBe(false);
  });
});

const shopId = '550e8400-e29b-41d4-a716-446655440000';
const productId = '550e8400-e29b-41d4-a716-446655440001';

const visitCapture = {
  shopId,
  evidenceCapturedAt: '2026-12-16T09:20:00.000Z',
  readings: [],
};

describe('Online commands', () => {
  it('sets only a whole-minute Visit timeout from 5 through 30', () => {
    for (const visitSessionTimeoutMinutes of [5, 16, 30]) {
      const settings = { visitSessionTimeoutMinutes };
      expect(tenantSettingsSchema.parse(settings)).toEqual(settings);
      const command = { submissionId: shopId, ...settings };
      expect(updateTenantSettingsSchema.parse(command)).toEqual(command);
    }
    for (const visitSessionTimeoutMinutes of [4, 5.5, 31, '30', null])
      expect(
        tenantSettingsSchema.safeParse({ visitSessionTimeoutMinutes }).success,
      ).toBe(false);
  });

  it('requires a UUID on submission and rejects client authority', () => {
    for (const [schema, fields] of [
      [updateTenantSettingsSchema, { visitSessionTimeoutMinutes: 10 }],
      [
        createEmployeeCommandSchema,
        { username: 'seller', email: 'seller@example.org' },
      ],
      [generateInviteCommandSchema, { email: 'seller@example.org' }],
      [
        createShopCommandSchema,
        {
          name: 'Outlet',
          primaryPhone: '+919876543210',
          referenceLocation: { source: 'manual', latitude: 20, longitude: 72 },
        },
      ],
      [createProductCommandSchema, { name: 'Soap', sellingPrice: '10' }],
      [
        createVisitCommandSchema,
        {
          ...visitCapture,
          photo: { source: 'missing', reason: 'permission_denied' },
        },
      ],
    ] as const) {
      expect(schema.safeParse(fields).success).toBe(false);
      expect(
        schema.safeParse({ ...fields, submissionId: 'invalid' }).success,
      ).toBe(false);
      expect(
        schema.safeParse({ ...fields, submissionId: productId }).success,
      ).toBe(true);
      expect(
        schema.safeParse({ ...fields, submissionId: productId, role: 'admin' })
          .success,
      ).toBe(false);
    }
  });

  it('does not count a submission ID as an edit', () => {
    const submission = { submissionId: productId };
    expect(updateEmployeeSchema.safeParse(submission).success).toBe(false);
    for (const schema of [
      updateShopCommandSchema,
      updateProductCommandSchema,
    ]) {
      const empty = { ...submission, expectedVersion: 1 };
      expect(schema.safeParse(empty).success).toBe(false);
      expect(schema.safeParse({ ...empty, name: 'Edited' }).success).toBe(true);
    }
  });
});

describe('Shop registration', () => {
  const referenceLocation = {
    source: 'manual',
    latitude: 19.076,
    longitude: 72.8777,
  };
  const shop = {
    name: ' Corner Store ',
    primaryPhone: '+919876543210',
    referenceLocation,
  };
  it('normalizes names and empty addresses', () => {
    const empty = createShopSchema.parse({ ...shop, addressLine: '  ' });
    expect(empty).toEqual({
      ...shop,
      name: 'Corner Store',
      addressLine: null,
    });
    expect(createShopSchema.parse(empty)).toEqual(empty);
  });
  it.each([
    undefined,
    '919876543210',
    '+0123456789',
    '+91 98765 43210',
    '+1234567',
    '+1234567890123456',
    '+12345abcde',
  ])('rejects invalid phone %s', (primaryPhone) => {
    expect(createShopSchema.safeParse({ ...shop, primaryPhone }).success).toBe(
      false,
    );
  });
  it.each([
    undefined,
    { ...referenceLocation, latitude: 95 },
    { ...referenceLocation, longitude: 200 },
    { ...referenceLocation, source: 'device_current' },
    { ...referenceLocation, trustStatus: 'trusted' },
    { ...referenceLocation, requestedAccuracy: 'high' },
  ])('rejects incomplete or inconsistent coordinates %o', (input) => {
    expect(
      createShopSchema.safeParse({ ...shop, referenceLocation: input }).success,
    ).toBe(false);
  });
});

describe('Order inputs', () => {
  const item = { productId, quantity: 10, expectedProductVersion: 1 };
  const order = {
    shopId,
    submissionId: '550e8400-e29b-41d4-a716-446655440002',
    intakeMethod: 'phone',
    items: [item],
  };
  it('accepts product, reviewed version and quantity on a line without accepting a price', () => {
    expect(createOrderSchema.safeParse(order).success).toBe(true);
    expect(
      createOrderSchema.safeParse({
        ...order,
        items: [{ ...item, unitPrice: 45.5 }],
      }).success,
    ).toBe(false);
  });
  it('rejects empty items', () => {
    expect(createOrderSchema.safeParse({ ...order, items: [] }).success).toBe(
      false,
    );
  });
  it.each([-1, 0, 1.5])('rejects invalid quantity %s', (quantity) => {
    expect(
      createOrderSchema.safeParse({
        ...order,
        items: [{ ...item, quantity }],
      }).success,
    ).toBe(false);
  });
});

describe('Product amounts', () => {
  it.each([
    ['45', '45.00'],
    ['45.5', '45.50'],
    ['0.01', '0.01'],
    ['9999999999.99', '9999999999.99'],
  ])('canonicalizes %s', (input, expected) => {
    expect(
      createProductSchema.parse({ name: 'Soap', sellingPrice: input })
        .sellingPrice,
    ).toBe(expected);
  });
  it.each([
    45.5,
    '-10',
    '0',
    '0.00',
    '0.001',
    '1e2',
    '10000000000.00',
    '1,000',
    '2a00',
  ])('rejects invalid price %s', (sellingPrice) => {
    expect(
      createProductSchema.safeParse({ name: 'Soap', sellingPrice }).success,
    ).toBe(false);
  });
  it('rejects stock inputs', () => {
    expect(
      createProductSchema.safeParse({
        name: 'Soap',
        sellingPrice: '45.50',
        stockQuantity: 0,
      }).success,
    ).toBe(false);
  });
});

describe('Visits', () => {
  const receipt = {
    source: 'live_camera',
    mediaId: '92026b37-e543-4d94-9a57-f275747074fe',
    capturedAt: '2026-12-16T09:20:00.000Z',
  };
  it('limits a visiting colleague to a display name and deadline, and a start lookup to its ID', () => {
    const visitor = { salesmanName: 'Sam', expiresAt: receipt.capturedAt };
    const visitorSchema = fieldVisitSessionsSchema.shape.visitor;
    expect(visitorSchema.parse(visitor)).toEqual(visitor);
    expect(visitorSchema.parse(null)).toBeNull();
    expect(
      visitorSchema.safeParse({ ...visitor, salesmanId: shopId }).success,
    ).toBe(false);
    const pending = { submissionId: productId, visitId: null };
    expect(visitSubmissionStatusSchema.parse(pending)).toEqual(pending);
    expect(
      visitSubmissionStatusSchema.safeParse({ ...pending, photo: receipt })
        .success,
    ).toBe(false);
  });
  it('requires the Shop for upload and only a receipt for attachment', () => {
    const upload = { shopId, ...receipt };
    expect(visitPhotoUploadSchema.parse(upload)).toEqual(upload);
    expect(uploadedVisitPhotoSchema.safeParse(upload).success).toBe(false);
    expect(
      createVisitSchema.safeParse({ ...visitCapture, photo: receipt }).success,
    ).toBe(true);
  });
  it.each([
    { source: 'gallery' },
    { source: 'file' },
    { uri: 'file:///photo.jpg' },
    { mediaId: 'file:///photo.jpg' },
    { objectKey: 'private' },
    { capturedAt: 'today' },
  ])('rejects invalid evidence %o on upload and attachment', (fields) => {
    const photo = { ...receipt, ...fields };
    expect(visitPhotoUploadSchema.safeParse({ shopId, ...photo }).success).toBe(
      false,
    );
    expect(
      createVisitSchema.safeParse({ ...visitCapture, photo }).success,
    ).toBe(false);
  });
  it('requires a reason to submit missing evidence for review', () => {
    const photo = { source: 'missing', reason: 'permission_denied' };
    expect(
      createVisitSchema.safeParse({ ...visitCapture, photo }).success,
    ).toBe(true);
    expect(createVisitSchema.safeParse(visitCapture).success).toBe(false);
    expect(
      createVisitSchema.safeParse({
        ...visitCapture,
        photo: { source: 'missing' },
      }).success,
    ).toBe(false);
  });
  it('rejects a client claim of verification and a photo URL', () => {
    expect(
      createVisitSchema.safeParse({
        ...visitCapture,
        photo: receipt,
        gpsVerified: true,
        photoUrl: 'file://visit.jpg',
      }).success,
    ).toBe(false);
  });
});

describe('Payments', () => {
  const payment = {
    submissionId: '550e8400-e29b-41d4-a716-446655440003',
    orderId: shopId,
    paymentMethod: 'upi',
    amountPaid: '500.00',
  };
  it('accepts a decimal payment', () => {
    expect(createPaymentSchema.safeParse(payment).success).toBe(true);
  });
  it('rejects invalid method', () => {
    expect(
      createPaymentSchema.safeParse({ ...payment, paymentMethod: 'crypto' })
        .success,
    ).toBe(false);
  });
  it('rejects zero payments', () => {
    expect(
      createPaymentSchema.safeParse({ ...payment, amountPaid: '0.00' }).success,
    ).toBe(false);
  });
});
