import { describe, it, expect } from 'vitest';
import {
  registerBusinessSchema,
  loginSchema,
  createShopSchema,
  createOrderSchema,
  createProductSchema,
  createVisitSchema,
  createPaymentSchema,
  createEmployeeSchema,
} from '../schemas/index';

describe('Auth Schemas', () => {
  describe('registerBusinessSchema', () => {
    it('accepts valid registration input', () => {
      const input = {
        businessName: 'Test Corp',
        username: 'admin1',
        email: 'admin@test.com',
        password: 'securepass123',
      };
      expect(registerBusinessSchema.safeParse(input).success).toBe(true);
    });

    it('rejects short business name', () => {
      const input = {
        businessName: 'A',
        username: 'admin1',
        email: 'admin@test.com',
        password: 'securepass123',
      };
      expect(registerBusinessSchema.safeParse(input).success).toBe(false);
    });

    it('rejects short password', () => {
      const input = {
        businessName: 'Test Corp',
        username: 'admin1',
        email: 'admin@test.com',
        password: '123',
      };
      expect(registerBusinessSchema.safeParse(input).success).toBe(false);
    });

    it('rejects invalid email', () => {
      const input = {
        businessName: 'Test Corp',
        username: 'admin1',
        email: 'not-an-email',
        password: 'securepass123',
      };
      expect(registerBusinessSchema.safeParse(input).success).toBe(false);
    });
  });

  describe('loginSchema', () => {
    it('accepts valid login input', () => {
      const input = { username: 'admin1', password: 'securepass123' };
      expect(loginSchema.safeParse(input).success).toBe(true);
    });

    it('rejects empty username', () => {
      const input = { username: '', password: 'securepass123' };
      expect(loginSchema.safeParse(input).success).toBe(false);
    });
  });

  describe('createEmployeeSchema', () => {
    it('accepts valid employee input', () => {
      const input = {
        username: 'salesman1',
        password: 'temppass123',
        phone: '9876543210',
      };
      expect(createEmployeeSchema.safeParse(input).success).toBe(true);
    });

    it('requires the server to set the role', () => {
      const input = {
        username: 'salesman1',
        password: 'temppass123',
      };
      const result = createEmployeeSchema.safeParse(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).not.toHaveProperty('role');
      }
    });
  });
});

const shopId = '550e8400-e29b-41d4-a716-446655440000';
const productId = '550e8400-e29b-41d4-a716-446655440001';

describe('Sole Admin', () => {
  it('requires a recovery email for registration', () => {
    expect(
      registerBusinessSchema.safeParse({
        businessName: 'Sales',
        username: 'owner',
        password: 'password123',
      }).success,
    ).toBe(false);
  });
  it('rejects a second Admin', () => {
    expect(
      createEmployeeSchema.safeParse({
        username: 'owner',
        password: 'password123',
        role: 'admin',
      }).success,
    ).toBe(false);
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
  it('permits review when evidence is missing', () => {
    expect(createVisitSchema.safeParse({ shopId }).success).toBe(true);
  });
  it('rejects a client claim of verification and a photo URL', () => {
    expect(
      createVisitSchema.safeParse({
        shopId,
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
