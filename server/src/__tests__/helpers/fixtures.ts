import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../../app.js';

export interface Actor {
  token: string;
  id: string;
  tenantId: string;
}

function actor(body: {
  accessToken: string;
  user: { id: string; tenantId: string };
}): Actor {
  return {
    token: 'Bearer ' + body.accessToken,
    id: body.user.id,
    tenantId: body.user.tenantId,
  };
}

export async function registerAdmin() {
  const username = 'admin_' + randomUUID();
  const { body } = await request(app)
    .post('/auth/register')
    .send({
      username,
      email: username + '@example.com',
      password: 'password123',
      businessName: 'Sales',
    })
    .expect(201);
  return actor(body);
}

export async function registerSalesman(admin: Actor) {
  const credentials = {
    username: 'sales_' + randomUUID(),
    password: 'password123',
  };
  await request(app)
    .post('/api/users')
    .set('Authorization', admin.token)
    .send(credentials)
    .expect(201);
  const { body } = await request(app)
    .post('/auth/login')
    .send(credentials)
    .expect(200);
  return actor(body);
}

export const shopInput = {
  name: 'Corner Store',
  primaryPhone: '+919876543210',
  referenceLocation: { source: 'manual', latitude: 19.076, longitude: 72.8777 },
};

export async function createShop(owner: Actor, name = 'Corner Store') {
  const { body } = await request(app)
    .post('/api/shops')
    .set('Authorization', owner.token)
    .send({ ...shopInput, name })
    .expect(201);
  return body;
}

export async function createProduct(
  admin: Actor,
  name = 'Soap',
  sellingPrice = '25.50',
) {
  const { body } = await request(app)
    .post('/api/products')
    .set('Authorization', admin.token)
    .send({ name, sellingPrice })
    .expect(201);
  return body;
}

export function orderBody(shopId: string, productId: string, quantity = 1) {
  return {
    submissionId: randomUUID(),
    shopId,
    intakeMethod: 'phone',
    items: [{ productId, quantity }],
  };
}

export async function createOrder(
  creator: Actor,
  shopId: string,
  productId: string,
  quantity = 1,
) {
  const { body } = await request(app)
    .post('/api/orders')
    .set('Authorization', creator.token)
    .send(orderBody(shopId, productId, quantity))
    .expect(201);
  return body;
}

export function publicTokenFrom(order: { shareUrl: string }) {
  return new URL(order.shareUrl).hash.slice(1);
}
