import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { AuthPayload } from '@sales-app/shared';
import { app } from './http.js';
import { testEnvironment } from './environment.js';
import { signIn } from './providers.js';

export { signIn };

export interface Actor {
  cookie: string;
  id: string;
  tenantId: string;
  email: string;
  sessionId: string;
}

export function session(user: Actor, role: AuthPayload['role']): AuthPayload {
  return {
    sub: user.id,
    sid: user.sessionId,
    tenantId: user.tenantId,
    role,
    tokenVersion: 0,
  };
}

async function actor(
  cookie: string,
  user: { id: string; tenantId: string; email: string },
): Promise<Actor> {
  const { body } = await request(app)
    .get('/api/auth/get-session')
    .set('Origin', testEnvironment.PUBLIC_APP_ORIGIN)
    .set('Cookie', cookie)
    .expect(200);
  return {
    cookie,
    id: user.id,
    email: user.email,
    tenantId: user.tenantId,
    sessionId: body.session.id,
  };
}

export async function registerAdmin() {
  const username = 'admin_' + randomUUID();
  const cookie = await signIn(username + '@example.com');
  const { body } = await request(app)
    .post('/auth/register')
    .set('Cookie', cookie)
    .send({ username, businessName: 'Sales' })
    .expect(201);
  return actor(cookie, body);
}

export async function registerSalesman(admin: Actor) {
  const username = 'sales_' + randomUUID();
  const email = username + '@example.com';
  await request(app)
    .post('/api/users')
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), username, email })
    .expect(201);
  const cookie = await signIn(email);
  const { body } = await request(app)
    .get('/api/users/me')
    .set('Cookie', cookie)
    .expect(200);
  return actor(cookie, body);
}

export const shopInput = {
  name: 'Corner Store',
  primaryPhone: '+919876543210',
  referenceLocation: { source: 'manual', latitude: 19.076, longitude: 72.8777 },
};

export async function createShop(owner: Actor, name = 'Corner Store') {
  const { body } = await request(app)
    .post('/api/shops')
    .set('Cookie', owner.cookie)
    .send({ submissionId: randomUUID(), ...shopInput, name })
    .expect(201);
  return body;
}

export const missingEvidence = {
  evidenceCapturedAt: new Date().toISOString(),
  readings: [],
  photo: {
    source: 'missing',
    reason: 'permission_denied',
  },
} as const;

export async function createProduct(
  admin: Actor,
  name = 'Soap',
  sellingPrice = '25.50',
) {
  const { body } = await request(app)
    .post('/api/products')
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), name, sellingPrice })
    .expect(201);
  return body;
}

export function orderBody(
  shopId: string,
  productId: string,
  quantity = 1,
  expectedProductVersion = 1,
) {
  return {
    submissionId: randomUUID(),
    shopId,
    intakeMethod: 'phone',
    items: [{ productId, quantity, expectedProductVersion }],
  };
}

export async function createOrder(
  creator: Actor,
  shopId: string,
  productId: string,
  quantity = 1,
  expectedProductVersion = 1,
) {
  const { body } = await request(app)
    .post('/api/orders')
    .set('Cookie', creator.cookie)
    .send(orderBody(shopId, productId, quantity, expectedProductVersion))
    .expect(201);
  return body;
}

export function publicTokenFrom(order: { shareUrl: string | null }) {
  if (!order.shareUrl) throw new Error('Expected an active Order Status Link');
  return new URL(order.shareUrl).hash.slice(1);
}
