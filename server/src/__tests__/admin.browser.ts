import { randomUUID } from 'node:crypto';
import { adminOrderDetailSchema, userSchema } from '@sales-app/shared';
import request from 'supertest';
import { it, expect } from 'vitest';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { openAdmin } from './helpers/browser.js';
import { signIn, missingEvidence, shopInput } from './helpers/fixtures.js';
import { app } from './helpers/http.js';

const web = config.PUBLIC_APP_ORIGIN;
const api = config.BETTER_AUTH_URL;

async function registerAndRecover(provider: 'google' | 'apple') {
  const admin = await openAdmin(provider);
  const { page, button, click, see, nav, fill } = admin;
  const providerName = provider === 'google' ? 'Google' : 'Apple';
  const login = 'Continue with ' + providerName;

  await click(login);
  await fill('Business name', 'Prakash Soap');
  await fill('Username', 'anika_' + randomUUID().slice(0, 8));
  await click('Create business');
  await see('No orders yet');
  const currentUser = async () =>
    userSchema.parse(
      await (await page.request.get(api + '/api/users/me')).json(),
    );
  const { id, tenantId } = await currentUser();

  await nav('Profile & settings');
  await see(providerName + ' account');
  await click('Sign out on this device');
  await click('Confirm sign-out');
  await button(login).waitFor();
  expect((await page.request.get(api + '/api/users/me')).status()).toBe(401);
  await click(login);
  await see('Order value');
  expect(await currentUser()).toMatchObject({ id, tenantId, role: 'admin' });
  return admin;
}

it('Google sign-in through Shop and Product setup to a refunded phone Order', async () => {
  const { page, button, click, see, nav, fill, clipboard } =
    await registerAndRecover('google');

  await nav('Shops');
  await see('0 shops');
  await click('Register New Shop');
  await fill('Shop name', 'Mango Store');
  await fill('Primary phone', '+919876543210');
  await click('Continue');
  await fill('Address (optional)', 'Green Road');
  await fill('Latitude', '19.01');
  await fill('Longitude', '72.89');
  expect(await button(/pick on map/i).count()).toBe(0);
  await click('Submit');
  await click('View shop');
  await see('Green Road');
  await see('19.01, 72.89');
  await see('Manual pin · Revision 1');
  await see('Awaiting confirmation · Untrusted');
  const [popup] = await Promise.all([
    page.context().waitForEvent('page'),
    click('Open in Maps'),
  ]);
  await popup.waitForURL(
    'https://www.google.com/maps/search/?api=1&query=19.01,72.89',
  );
  await popup.close();
  await click('Edit shop');
  await fill('Shop name', 'Mango Market');
  await click('Save changes');
  await see('Mango Market');
  await click('Archive shop');
  await click('Confirm archive');
  await click('Restore shop');
  await click('Confirm restore');
  await button('Archive shop').waitFor();
  await click('Back');
  await fill('Search by name', 'Unlisted');
  await see('0 shops');
  await fill('Search by name', 'Mango');
  await button(/^Shop Mango Market/).waitFor();
  expect(await button(/switch to map view/i).count()).toBe(0);
  expect(
    await page
      .getByText(/map preview|map unavailable|map coming soon/i)
      .count(),
  ).toBe(0);

  await nav('Product Catalog');
  await click('Add Product');
  await fill('Product name', 'Neem soap');
  await fill('Selling price (INR)', '25.50');
  await click('Add Product');
  await click('View product');
  await click('Edit Product');
  await fill('Selling price (INR)', '25.75');
  await click('Save Changes');
  await see('₹25.75');
  await click('Archive product');
  await click('Confirm archive');
  await click('Restore product');
  await click('Confirm restore');
  await button('Edit Product').waitFor();

  await nav('Orders');
  await click('New Order');
  await click(/^Select Mango Market/);
  await click('Phone');
  await click('Increase Neem soap');
  await click('Increase Neem soap');
  await click('Review order');
  await button('Place order').waitFor();
  expect(await button('Copy status link').count()).toBe(0);
  await click('Place order');
  await button('Copy status link').waitFor();

  // Inspect the acknowledged Order through this browser's authenticated API.
  const orderUrl = api + '/api' + new URL(page.url()).pathname;
  const order = async () =>
    adminOrderDetailSchema.parse(
      await (await page.request.get(orderUrl)).json(),
    );
  const before = await order();
  expect(before.totalAmount).toBe('51.50');
  await click('Preview and print');
  await see('Not a tax invoice');
  await click('Close');
  expect(before.shareUrl?.startsWith(web + '/order#')).toBe(true);
  for (let copy = 0; copy < 2; copy++) {
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await click('Copy status link');
    await see('Status link copied.');
    // Avoid printing a private status link on mismatch.
    expect((await clipboard()) === before.shareUrl).toBe(true);
  }
  const after = await order();
  expect(after.version).toBe(before.version);
  expect(after.cancellationWindowExpiresAt).toBe(
    before.cancellationWindowExpiresAt,
  );

  await click('Start preparing');
  await click('Confirm preparation');
  await see('Preparation started.');
  await click('Record payment');
  await fill('Amount (INR)', '21.50');
  await page.getByRole('radio', { name: 'UPI' }).click();
  await click('Save payment');
  await see('Partially paid');
  await click(/^Correct payment of ₹21.50/);
  await fill('Corrected amount (INR)', '20.50');
  await fill('Reason', 'Transcription error');
  await click('Save correction');
  await see(/Payment corrected.*Outstanding ₹31.00/);

  await click('Cancel order');
  await fill('Reason', 'Incorrect quantity');
  await click('Confirm cancellation');
  await see('Due back · ₹20.50');
  await click('Record refund');
  await page.getByRole('radio', { name: 'Cash' }).click();
  await click('Save refund');
  await see('Refunded · ₹20.50');
  await page.reload();
  await see('Refunded · ₹20.50');
  expect(await button(/^Correct payment/).count()).toBe(0);
});

it('Apple sign-in through invitation, Shop and Visit review, deactivation and expiry', async () => {
  const { page, button, click, see, nav, fill, clipboard } =
    await registerAndRecover('apple');

  const email = randomUUID() + '@example.org';
  await nav('Team Management');
  await click('Add Salesman');
  await fill('Google or Apple account email', email);
  await click('Create invitation link');
  await click('Copy invitation link');
  await see('Invitation link copied.');
  const invitation = new URL(await clipboard());
  expect(invitation.origin).toBe(web);
  await click('Done');

  // Salesman UI follows the Admin gate. Act through real authenticated API commands.
  const cookie = await signIn(email);
  const post = (path: string, body: object) =>
    request(app)
      .post(path)
      .set('Cookie', cookie)
      .send({ submissionId: randomUUID(), ...body });
  const username = 'seller_' + randomUUID().slice(0, 8);
  await request(app)
    .post('/auth/register-salesman')
    .set('Cookie', cookie)
    .send({ token: invitation.hash.slice(1), username })
    .expect(201);
  const { body: shop } = await post('/api/shops', {
    ...shopInput,
    name: 'North Store',
  }).expect(201);

  await nav('Dashboard');
  await see('Order value');
  await page.reload();
  await click('Notifications, 1 unread');
  await click('Mark as read');
  await button('Mark as read').waitFor({ state: 'hidden' });
  await click('Review shop');
  await click('Approve');
  await click('Confirm approval');
  await see('Shop approved.');

  await post('/api/shops', {
    ...shopInput,
    name: 'South Store',
    primaryPhone: '+919876543211',
  }).expect(201);
  await click('Back');
  await click('Back');
  await click('Shops awaiting approval, 1');
  await click('Review South Store');
  await click('Reject');
  await fill('Rejection reason', 'Wrong address');
  await click('Confirm rejection');
  await see('Shop rejected.');

  const { body: visit } = await post('/api/visits', {
    ...missingEvidence,
    shopId: shop.id,
  }).expect(201);
  await post('/api/visits/' + visit.id + '/complete', {}).expect(200);
  await click('Back');
  await click('Back');
  await nav('Visit history');
  await click('Review queue');
  await click(/^View visit at North Store/);
  await see('Missing GPS readings');
  await see('Camera permission denied');
  await click('Accept visit');
  await fill('Reason', 'Retailer confirmed by phone');
  await click('Confirm acceptance');
  await see('Visit accepted by Admin.');

  await click('View Salesman');
  await see(username);
  await click('Deactivate Salesman');
  await click('Confirm deactivation');
  await button('Activate Salesman').waitFor();
  await request(app).get('/api/users/me').set('Cookie', cookie).expect(401);

  // Expire the browser's real session in the emulator without changing the cookie.
  const { session } = await (
    await page.request.get(api + '/api/auth/get-session')
  ).json();
  await db
    .doc('sessions/' + session.id)
    .update({ expiresAt: new Date(Date.now() - 1000) });
  await page.reload();
  await button('Continue with Apple').waitFor();
});
