import { describe, it, expect } from 'vitest';
import {
  registerBusinessSchema,
  createShopSchema,
  createOrderSchema,
  createProductSchema,
  createVisitSchema,
  visitPhotoUploadSchema,
  uploadedVisitPhotoSchema,
  createPaymentSchema,
  createEmployeeSchema,
  registerSalesmanSchema,
  updateProfileSchema,
} from '../schemas/index';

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
    expect(updateProfileSchema.parse({ phone: null })).toEqual({ phone: null });
    expect(
      updateProfileSchema.safeParse({ phone: null, newPassword: 'testvalue' })
        .success,
    ).toBe(false);
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
  });
});

const shopId = '550e8400-e29b-41d4-a716-446655440000';
const productId = '550e8400-e29b-41d4-a716-446655440001';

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
    expect(createShopSchema.parse({ ...shop, addressLine: '  ' })).toEqual({
      ...shop,
      name: 'Corner Store',
      addressLine: null,
    });
  });
  it.each([
    undefined,
    '919876543210',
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
  const item = { productId, quantity: 10 };
  const order = {
    shopId,
    submissionId: '550e8400-e29b-41d4-a716-446655440002',
    intakeMethod: 'phone',
    items: [item],
  };
  it('accepts only product and quantity on a line', () => {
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
        items: [{ productId, quantity }],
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
  it('requires the Shop for upload and only a receipt for attachment', () => {
    const upload = { shopId, ...receipt };
    expect(visitPhotoUploadSchema.parse(upload)).toEqual(upload);
    expect(uploadedVisitPhotoSchema.safeParse(upload).success).toBe(false);
    expect(
      createVisitSchema.safeParse({ shopId, photo: receipt }).success,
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
    expect(createVisitSchema.safeParse({ shopId, photo }).success).toBe(false);
  });
  it('requires a reason to submit missing evidence for review', () => {
    const photo = { source: 'missing', reason: 'permission_denied' };
    expect(createVisitSchema.safeParse({ shopId, photo }).success).toBe(true);
    expect(createVisitSchema.safeParse({ shopId }).success).toBe(false);
    expect(
      createVisitSchema.safeParse({ shopId, photo: { source: 'missing' } })
        .success,
    ).toBe(false);
  });
  it('rejects a client claim of verification and a photo URL', () => {
    expect(
      createVisitSchema.safeParse({
        shopId,
        photo: receipt,
        gpsVerified: true,
        photoUrl: 'file://visit.jpg',
      }).success,
    ).toBe(false);
  });
});

describe('Payments', () => {
  const payment = {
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
